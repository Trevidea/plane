"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import videojs from "video.js";
import { ArrowLeft, ClipboardList } from "lucide-react";
// import "video.js/dist/video-js.css";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Button } from "@plane/ui";
import {
  buildSgEventAnnotationDisplayMeta,
  buildSgEventAnnotationVideoItem,
  buildSgEventAnnotationViewKey,
  findSgEventMediaReference,
  getSgEventMediaReferenceAnnotations,
  VideoAnnotationEditor,
} from "@/components/annotation";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { SgEventDetailPage } from "@/components/issues/issue-detail/sg-event-detail-page";
import { beginWorkflow, observeVideoReadiness } from "@/helpers/workflow-diagnostics";
import { useMember } from "@/hooks/store/use-member";
import { useAppRouter } from "@/hooks/use-app-router";
import { useUserReadOnly } from "@/hooks/use-user-readonly";
import type { TCustomPlaylistAnnotation } from "@/services/media-library.service";
import { MediaLibraryService, MEDIA_EVENT_CUSTOM_PLAYLISTS_KEY } from "@/services/media-library.service";
import { PLAYER_STYLE } from "../constants/player-styles";
import { useDocumentPreview, useResolvedMediaSources } from "../hooks/media-detail-hooks";
import { useMediaLibraryItem } from "../hooks/use-media-library-item";
import type { TMediaItem } from "../types/media-library.types";
import {
  createCustomPlaylistClockState,
  mapCustomPlaylistTimelineTimeToMedia,
  updateCustomPlaylistClock,
} from "../utils/custom-playlist-timeline";
import type { TCustomPlaylistSourceRange } from "../utils/custom-playlist-timeline";
import {
  getCaptionTracks,
  getMetaString,
  getQualitySelection,
  getVideoMimeType,
  getVideoRepresentations,
} from "../utils/media-detail-utils";
import { isEventMediaItem } from "../utils/media-event";
import { buildMediaViewStorageKey, shouldRecordMediaPlaybackView } from "../utils/media-view-counter";
import { canCreateUploadedVideoCard } from "../utils/uploaded-video-card";
import { MediaDetailPreview } from "./media-detail-preview";
import { MediaDetailSidebar } from "./media-detail-sidebar";
import { UploadedVideoCreateCard } from "./uploaded-video-create-card";

type TPipCaptionMode = "disabled" | "hidden" | "showing";

const MEDIA_VIEWER_SESSION_KEY = "plane-media-viewer-session-id";

const getMediaViewerSessionId = () => {
  if (typeof window === "undefined") return "";
  try {
    const existing = window.localStorage.getItem(MEDIA_VIEWER_SESSION_KEY);
    if (existing) return existing;
    const next =
      typeof window.crypto?.randomUUID === "function"
        ? window.crypto.randomUUID()
        : `viewer-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    window.localStorage.setItem(MEDIA_VIEWER_SESSION_KEY, next);
    return next;
  } catch {
    return `viewer-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
};
const VIDEO_READY_STATE_HAVE_CURRENT_DATA = 2;

const getPositiveSeconds = (value: string) => {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
};

const parseCustomPlaylistSourceRanges = (value: string): TCustomPlaylistSourceRange[] =>
  value
    .split(",")
    .map((range) => range.split(":", 2).map(Number))
    .filter(
      (range): range is [number, number] =>
        range.length === 2 &&
        Number.isFinite(range[0]) &&
        Number.isFinite(range[1]) &&
        range[0] >= 0 &&
        range[1] > range[0]
    );

const getSavedCustomPlaylist = (
  meta: Record<string, unknown> | null | undefined,
  playlistId: string
): Record<string, unknown> | null => {
  const playlists = meta?.[MEDIA_EVENT_CUSTOM_PLAYLISTS_KEY];
  if (!Array.isArray(playlists) || !playlistId) return null;

  const playlist = playlists.find(
    (entry) =>
      typeof entry === "object" && entry !== null && String((entry as Record<string, unknown>).id ?? "") === playlistId
  );
  return typeof playlist === "object" && playlist !== null ? (playlist as Record<string, unknown>) : null;
};

const getSavedCustomPlaylistSourceRanges = (
  meta: Record<string, unknown> | null | undefined,
  playlistId: string
): TCustomPlaylistSourceRange[] => {
  const clips = getSavedCustomPlaylist(meta, playlistId)?.clips;
  if (!Array.isArray(clips)) return [];

  const ranges = clips.map((entry) => {
    if (typeof entry !== "object" || entry === null) return null;
    const clip = entry as Record<string, unknown>;
    const startSeconds = Number(clip.startSeconds);
    const endSeconds = Number(clip.endSeconds);
    return Number.isFinite(startSeconds) &&
      Number.isFinite(endSeconds) &&
      startSeconds >= 0 &&
      endSeconds > startSeconds
      ? ([startSeconds, endSeconds] as const)
      : null;
  });

  return ranges.every((range): range is TCustomPlaylistSourceRange => range !== null) ? ranges : [];
};

const getLegacyCustomPlaylistAnnotations = (
  meta: Record<string, unknown> | null | undefined,
  playlistId: string
): TCustomPlaylistAnnotation[] | null => {
  const annotations = getSavedCustomPlaylist(meta, playlistId)?.annotations;
  return Array.isArray(annotations) ? (annotations as TCustomPlaylistAnnotation[]) : null;
};

type TVideoJsComponent = {
  getChild?: (componentName: string) => TVideoJsComponent | undefined;
  getCurrentTime_?: () => number;
  getPercent?: () => number;
  stepBack?: () => void;
  stepForward?: () => void;
  update?: () => unknown;
  updateTextNode_?: (displaySeconds: number) => void;
  userSeek_?: (mediaSeconds: number) => void;
};
type TVideoJsPlayerWithControlBar = ReturnType<typeof videojs> & {
  controlBar?: TVideoJsComponent;
};

const getVideoJsSeekBar = (player: ReturnType<typeof videojs>) =>
  (player as TVideoJsPlayerWithControlBar).controlBar?.getChild?.("ProgressControl")?.getChild?.("SeekBar");

const updateCustomPlaylistPlayerTimeDisplays = (
  player: ReturnType<typeof videojs>,
  currentTimeSeconds: number,
  durationSeconds: number
) => {
  const controlBar = (player as TVideoJsPlayerWithControlBar).controlBar;
  controlBar?.getChild?.("CurrentTimeDisplay")?.updateTextNode_?.(currentTimeSeconds);
  controlBar?.getChild?.("DurationDisplay")?.updateTextNode_?.(durationSeconds);
  getVideoJsSeekBar(player)?.update?.();
};

const getCustomPlaylistMediaRange = (player: ReturnType<typeof videojs>) => {
  const reportedDuration = Number(player.duration?.() ?? 0);
  const reportedDurationSeconds = Number.isFinite(reportedDuration) && reportedDuration > 0 ? reportedDuration : null;
  const seekable = player.seekable?.();

  if (!seekable?.length) return { durationSeconds: reportedDurationSeconds, startSeconds: 0 };

  try {
    const startSeconds = Math.max(0, Number(seekable.start(0)) || 0);
    const endSeconds = Number(seekable.end(seekable.length - 1));
    const seekableDurationSeconds =
      Number.isFinite(endSeconds) && endSeconds > startSeconds ? endSeconds - startSeconds : null;
    return {
      durationSeconds: startSeconds > 0 && seekableDurationSeconds ? seekableDurationSeconds : reportedDurationSeconds,
      startSeconds,
    };
  } catch {
    return { durationSeconds: reportedDurationSeconds, startSeconds: 0 };
  }
};

const MediaDetailPage = () => {
  const { mediaId, workspaceSlug, projectId } = useParams() as {
    mediaId: string;
    workspaceSlug: string;
    projectId: string;
  };
  const cardMediaKey = `${workspaceSlug}:${projectId}:${mediaId}`;
  const isReadOnlyUser = useUserReadOnly(workspaceSlug, projectId);
  const currentCardMediaKeyRef = useRef(cardMediaKey);
  currentCardMediaKeyRef.current = cardMediaKey;
  const [creatingCardFor, setCreatingCardFor] = useState<string | null>(null);
  const [savingAnnotationsFor, setSavingAnnotationsFor] = useState<string | null>(null);
  const router = useAppRouter();
  const { getUserDetails } = useMember();
  const searchParams = useSearchParams();
  const fromParam = searchParams.get("from") ?? "";
  const annotationParam = (searchParams.get("annotation") ?? searchParams.get("annotate") ?? "").toLowerCase();
  const shouldOpenVideoAnnotationWorkspaceFromQuery =
    !isReadOnlyUser && ["1", "true", "open", "video"].includes(annotationParam);
  const annotationSessionParam = searchParams.get("annotationSession") ?? "";
  const annotationStreamParam = searchParams.get("stream") ?? "";
  const annotationStreamIdParam = searchParams.get("streamId") ?? "";
  const annotationDeviceIdParam = searchParams.get("deviceId") ?? "";
  const annotationViewKeyParam = searchParams.get("viewKey") ?? "";
  const annotationVideoSrcParam = searchParams.get("videoSrc") ?? "";
  const annotationViewParam = searchParams.get("view") ?? "";
  const customPlaylistIdParam = searchParams.get("customPlaylistId") ?? "";
  const customPlaylistDurationParam = searchParams.get("playlistDuration") ?? "";
  const customPlaylistRangesParam = searchParams.get("playlistRanges") ?? "";
  const customPlaylistDurationSeconds = useMemo(
    () => getPositiveSeconds(customPlaylistDurationParam),
    [customPlaylistDurationParam]
  );
  const isCustomPlaylistAnnotation = Boolean(
    shouldOpenVideoAnnotationWorkspaceFromQuery && customPlaylistIdParam.trim()
  );
  const backHref = useMemo(() => {
    const defaultHref = `/${workspaceSlug}/projects/${projectId}/media-library`;
    const projectHrefPrefix = `/${workspaceSlug}/projects/${projectId}`;
    if (!fromParam || !fromParam.startsWith("/") || fromParam.startsWith("//")) return defaultHref;
    if (fromParam !== projectHrefPrefix && !fromParam.startsWith(`${projectHrefPrefix}/`)) return defaultHref;
    return fromParam;
  }, [fromParam, projectId, workspaceSlug]);
  const { item: rawItem, isLoading } = useMediaLibraryItem(workspaceSlug, projectId, mediaId, annotationSessionParam);
  const customPlaylistSourceRanges = useMemo(() => {
    const queryRanges = parseCustomPlaylistSourceRanges(customPlaylistRangesParam);
    return queryRanges.length > 0
      ? queryRanges
      : getSavedCustomPlaylistSourceRanges(rawItem?.meta, customPlaylistIdParam.trim());
  }, [customPlaylistIdParam, customPlaylistRangesParam, rawItem?.meta]);
  const legacyCustomPlaylistAnnotations = useMemo(
    () => getLegacyCustomPlaylistAnnotations(rawItem?.meta, customPlaylistIdParam.trim()),
    [customPlaylistIdParam, rawItem?.meta]
  );
  const [mediaItemOverrides, setMediaItemOverrides] = useState<Partial<TMediaItem> | null>(null);
  const mediaLibraryService = useMemo(() => new MediaLibraryService(), []);
  const annotationVideoItem = useMemo(() => {
    if (!shouldOpenVideoAnnotationWorkspaceFromQuery) return null;

    const annotationItem = buildSgEventAnnotationVideoItem(rawItem, {
      deviceId: annotationDeviceIdParam,
      streamId: annotationStreamIdParam,
      streamName: annotationStreamParam,
      title: annotationViewParam,
      viewKey: annotationViewKeyParam,
      videoSrc: annotationVideoSrcParam,
    });
    if (!annotationItem || !isCustomPlaylistAnnotation || legacyCustomPlaylistAnnotations === null) {
      return annotationItem;
    }

    return {
      ...annotationItem,
      meta: {
        ...annotationItem.meta,
        annotations: legacyCustomPlaylistAnnotations,
      },
    };
  }, [
    annotationDeviceIdParam,
    annotationStreamParam,
    annotationStreamIdParam,
    annotationVideoSrcParam,
    annotationViewKeyParam,
    annotationViewParam,
    isCustomPlaylistAnnotation,
    legacyCustomPlaylistAnnotations,
    rawItem,
    shouldOpenVideoAnnotationWorkspaceFromQuery,
  ]);
  const baseItem = annotationVideoItem ?? rawItem;
  const item = useMemo(
    () => (baseItem ? { ...baseItem, ...(mediaItemOverrides ?? {}) } : baseItem),
    [baseItem, mediaItemOverrides]
  );
  const isSgEventAsset = useMemo(() => (item ? isEventMediaItem(item) : false), [item]);
  const handleMediaItemUpdated = useCallback((updates?: Partial<TMediaItem>) => {
    if (!updates || Object.keys(updates).length === 0) return;
    setMediaItemOverrides((prev) => ({ ...(prev ?? {}), ...updates }));
  }, []);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<ReturnType<typeof videojs> | null>(null);
  const narrationLockRef = useRef(false);
  const previousPlayerControlsRef = useRef<boolean | null>(null);
  const [isNarrationRecordingLocked, setIsNarrationRecordingLocked] = useState(false);
  const viewRecordedRef = useRef(false);
  const [isImageZoomOpen, setIsImageZoomOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isVideoFrameReady, setIsVideoFrameReady] = useState(false);
  const [isVideoAnnotationMode, setIsVideoAnnotationMode] = useState(false);
  const [isVideoAnnotationWorkspaceOpen, setIsVideoAnnotationWorkspaceOpen] = useState(false);
  const [hasUnsavedVideoAnnotationChanges, setHasUnsavedVideoAnnotationChanges] = useState(false);
  const [videoAnnotationWorkspaceActivationKey, setVideoAnnotationWorkspaceActivationKey] = useState(0);
  const [videoAnnotationBackPromptKey, setVideoAnnotationBackPromptKey] = useState(0);
  const [currentVideoSeconds, setCurrentVideoSeconds] = useState(0);
  const [currentVideoDurationSeconds, setCurrentVideoDurationSeconds] = useState<number | null>(null);
  const [videoAnnotationPropertiesElement, setVideoAnnotationPropertiesElement] = useState<HTMLDivElement | null>(null);
  const [videoAnnotationToolbarElement, setVideoAnnotationToolbarElement] = useState<HTMLDivElement | null>(null);
  const [videoTimelineElement, setVideoTimelineElement] = useState<HTMLDivElement | null>(null);
  const [playerTick, setPlayerTick] = useState(0);
  const [qualitySelection, setQualitySelection] = useState<string | null>(null);
  const [playerElement, setPlayerElement] = useState<HTMLElement | null>(null);
  const videoAnnotationSaveBeforeCloseRef = useRef<(() => Promise<boolean>) | null>(null);
  const customPlaylistClockRef = useRef(createCustomPlaylistClockState());
  const customPlaylistTimelineSecondsRef = useRef(0);
  const settingsPanelRef = useRef<HTMLDivElement | null>(null);
  const pipCaptionModesRef = useRef<Array<{ track: TextTrack; mode: TPipCaptionMode }>>([]);
  const inactivityTimeoutRef = useRef<number | null>(null);
  const annotationEventJsonSource = rawItem?.fileSrc || rawItem?.downloadSrc || "";
  useEffect(() => {
    setMediaItemOverrides(null);
    viewRecordedRef.current = false;
  }, [annotationSessionParam, annotationViewKeyParam, customPlaylistIdParam, rawItem?.id]);

  useEffect(() => {
    setCurrentVideoSeconds(0);
    setCurrentVideoDurationSeconds(null);
    setIsVideoFrameReady(false);
    setIsVideoAnnotationMode(false);
    setIsVideoAnnotationWorkspaceOpen(false);
  }, [annotationSessionParam, annotationViewKeyParam, customPlaylistIdParam, item?.id]);

  useEffect(() => {
    const sourceItem = rawItem;
    if (!shouldOpenVideoAnnotationWorkspaceFromQuery || !annotationEventJsonSource || !sourceItem) return;

    let isCancelled = false;
    const loadEventViewAnnotations = async () => {
      for (const credentials of ["include", "omit"] as const) {
        try {
          const response = await fetch(annotationEventJsonSource, { cache: "no-store", credentials });
          if (!response.ok) continue;

          const payload = await response.json().catch(() => null);
          const eventPayload =
            payload && typeof payload === "object" && !Array.isArray(payload)
              ? (payload as Record<string, unknown>)
              : null;
          if (!eventPayload || isCancelled) return;

          const annotationVideoSource =
            annotationVideoSrcParam ||
            (typeof annotationVideoItem?.videoSrc === "string" ? annotationVideoItem.videoSrc : "") ||
            (typeof annotationVideoItem?.fileSrc === "string" ? annotationVideoItem.fileSrc : "");
          const annotationOptions = {
            deviceId: annotationDeviceIdParam,
            eventPayload,
            streamId: annotationStreamIdParam,
            streamName: annotationStreamParam,
            title: annotationViewParam,
            viewKey: annotationViewKeyParam,
            videoSrc: annotationVideoSource,
          };
          const eventAnnotationReference = isCustomPlaylistAnnotation
            ? findSgEventMediaReference(sourceItem.meta ?? {}, annotationOptions)
            : null;
          const nextMeta = buildSgEventAnnotationDisplayMeta(sourceItem.meta ?? {}, annotationOptions);
          if (isCustomPlaylistAnnotation && !eventAnnotationReference && legacyCustomPlaylistAnnotations !== null) {
            nextMeta.annotations = legacyCustomPlaylistAnnotations;
          }
          handleMediaItemUpdated({
            meta: {
              ...(annotationVideoItem?.meta ?? {}),
              ...nextMeta,
            },
          });
          return;
        } catch {
          continue;
        }
      }
    };

    void loadEventViewAnnotations();

    return () => {
      isCancelled = true;
    };
  }, [
    annotationDeviceIdParam,
    annotationStreamIdParam,
    annotationStreamParam,
    annotationVideoSrcParam,
    annotationViewKeyParam,
    annotationViewParam,
    annotationVideoItem?.fileSrc,
    annotationVideoItem?.meta,
    annotationVideoItem?.videoSrc,
    annotationEventJsonSource,
    handleMediaItemUpdated,
    isCustomPlaylistAnnotation,
    legacyCustomPlaylistAnnotations,
    rawItem,
    shouldOpenVideoAnnotationWorkspaceFromQuery,
  ]);

  const meta = (item?.meta ?? {}) as Record<string, unknown>;
  const normalizedAction = (item?.action ?? "").toLowerCase();
  const documentFormat = item?.format?.toLowerCase() ?? "";
  const {
    resolvedVideoFormat,
    isVideoAction,
    isVideoFormat,
    isVideo,
    isHls,
    proxiedVideoSrc,
    effectiveVideoSrc,
    effectiveImageSrc,
    effectiveDocumentSrc,
    useCredentials,
    crossOrigin,
    useDocumentCredentials,
  } = useResolvedMediaSources({
    item,
    meta,
    documentFormat,
    normalizedAction,
  });
  console.log("Resolved Media Sources:", crossOrigin, useCredentials);
  const isPdf = item?.mediaType === "document" && documentFormat === "pdf";
  const isTextDocument =
    item?.mediaType === "document" && new Set(["txt", "json", "md", "log", "yaml", "yml", "xml"]).has(documentFormat);
  const isDocx = item?.mediaType === "document" && documentFormat === "docx";
  const isSpreadsheet = item?.mediaType === "document" && new Set(["xlsx", "xls", "csv"]).has(documentFormat);
  const isPptx = item?.mediaType === "document" && documentFormat === "pptx";
  const isBinaryDocument = item?.mediaType === "document" && !isTextDocument;
  const isSupportedDocument = item?.mediaType === "document" && (isPdf || isDocx || isSpreadsheet || isTextDocument);
  const isUnsupportedDocument = item?.mediaType === "document" && !isSupportedDocument;

  const {
    textPreview,
    textPreviewError,
    isTextPreviewLoading,
    documentPreviewUrl,
    documentPreviewHtml,
    documentPreviewError,
    isDocumentPreviewLoading,
  } = useDocumentPreview({
    item,
    documentFormat,
    effectiveDocumentSrc,
    isTextDocument,
    isBinaryDocument,
    isUnsupportedDocument,
    isDocx,
    isSpreadsheet,
    isPptx,
    useDocumentCredentials,
  });

  const sanitizedDocumentPreviewHtml = useMemo(
    () => (documentPreviewHtml ? DOMPurify.sanitize(documentPreviewHtml, { USE_PROFILES: { html: true } }) : ""),
    [documentPreviewHtml]
  );

  const handleTogglePip = useCallback(async () => {
    const video = videoRef.current as HTMLVideoElement | null;
    if (!video || typeof document === "undefined") return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if ((video as any).requestPictureInPicture) {
        await (video as any).requestPictureInPicture();
      }
    } catch (error) {
      console.error("Picture-in-Picture error:", error);
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Picture-in-Picture failed",
        message: "Your browser blocked Picture-in-Picture or it isn't supported for this media.",
      });
    }
  }, []);

  useEffect(() => {
    if (!isVideo) {
      setIsVideoFrameReady(false);
      if (playerRef.current) {
        playerRef.current.dispose();
        playerRef.current = null;
      }
      return;
    }

    const videoElement = videoRef.current;
    if (!videoElement || !videoElement.isConnected) return;

    if (playerRef.current && playerRef.current.el?.() !== videoElement) {
      playerRef.current.dispose();
      playerRef.current = null;
    }

    if (!playerRef.current) {
      const overflowButtonName = "OverflowMenuButton";
      const pipButtonName = "PipToggleButton";
      if (!videojs.getComponent(overflowButtonName)) {
        const Button = videojs.getComponent("Button");
        const OverflowMenuButton = class extends (Button as any) {
          constructor(playerInstance: any, options: any) {
            super(playerInstance, options);
            this.controlText("More");
            this.addClass("vjs-overflow-button");
            this.addClass("vjs-menu-button");
          }

          handleClick() {
            const playerInstance = this.player();
            playerInstance?.trigger?.("overflowtoggle");
          }
        };
        videojs.registerComponent(overflowButtonName, OverflowMenuButton as any);
      }
      if (!videojs.getComponent(pipButtonName)) {
        const Button = videojs.getComponent("Button");
        const PipToggleButton = class extends (Button as any) {
          constructor(playerInstance: any, options: any) {
            super(playerInstance, options);
            this.controlText("Picture in Picture");
            this.addClass("vjs-pip-toggle");
          }

          handleClick() {
            const playerInstance = this.player();
            playerInstance?.trigger?.("piptoggle");
          }
        };
        videojs.registerComponent(pipButtonName, PipToggleButton as any);
      }

      playerRef.current = videojs(videoElement, {
        controls: true,
        autoplay: isCustomPlaylistAnnotation ? "any" : true,
        preload: "auto",
        playsinline: true,
        crossOrigin,
        nativeTextTracks: false,
        playbackRates: [0.5, 0.75, 1, 1.25, 1.5, 2],
        html5: {
          vhs: {
            withCredentials: useCredentials,
            overrideNative: true,
          },
          nativeTextTracks: false,
        },
        controlBar: {
          children: [
            "currentTimeDisplay",
            "progressControl",
            "durationDisplay",
            "volumePanel",
            "subsCapsButton",
            "fullscreenToggle",
            "PipToggleButton",
            "OverflowMenuButton",
          ],
        },
      });

      const player = playerRef.current as any;
      if (!player) return;
      const resolvedPlayerElement = (() => {
        const element = player?.el?.() as HTMLElement | undefined;
        if (!element) return null;
        if (element.tagName.toLowerCase() === "video") return element.parentElement;
        return element;
      })();
      setPlayerElement(resolvedPlayerElement ?? null);

      const Button = videojs.getComponent("Button");
      const MenuButton = videojs.getComponent("MenuButton");
      const MenuItem = videojs.getComponent("MenuItem");
      const controlBar = player.controlBar;
      if (controlBar && !controlBar.getChild("PipToggleButton")) {
        controlBar.addChild("PipToggleButton", {});
      }
      if (controlBar && !controlBar.getChild("OverflowMenuButton")) {
        controlBar.addChild("OverflowMenuButton", {});
      }

      let qualityButton: any = null;
      let qualityRetryId: ReturnType<typeof setTimeout> | null = null;
      const qualityButtonName = "QualityMenuButton";

      const ensureQualityMenu = () => {
        const representations = getVideoRepresentations(player);
        const hasRealQualityInfo = representations.some((rep) => {
          const height = typeof rep?.height === "number" ? rep.height : 0;
          const bandwidth =
            typeof rep?.bandwidth === "number" ? rep.bandwidth : typeof rep?.bitrate === "number" ? rep.bitrate : 0;
          return height > 0 || bandwidth > 0;
        });
        if (representations.length === 0 && isHls && !qualityRetryId) {
          qualityRetryId = setTimeout(() => {
            qualityRetryId = null;
            if (playerRef.current === player) ensureQualityMenu();
          }, 500);
        }
        if (!hasRealQualityInfo) {
          if (qualityButton && player.controlBar) {
            player.controlBar.removeChild(qualityButton);
            qualityButton = null;
          }
          return;
        }

        if (!videojs.getComponent(qualityButtonName)) {
          const QualityMenuItem = class extends (MenuItem as any) {
            rep?: any;
            isAuto: boolean;

            constructor(playerInstance: any, options: any) {
              super(playerInstance, options);
              this.rep = options?.rep;
              this.isAuto = Boolean(options?.isAuto);
              this.on("click", this.handleClick);
            }

            handleClick() {
              const playerInstance = this.player();
              const reps = getVideoRepresentations(playerInstance);
              if (!reps.length) return;
              if (this.isAuto) {
                reps.forEach((rep) => rep?.enabled?.(true));
              } else {
                reps.forEach((rep) => rep?.enabled?.(rep === this.rep));
              }
              playerInstance.trigger("qualitychange");
              const button = playerInstance?.controlBar?.getChild?.(qualityButtonName) as any;
              button?.update?.();
            }
          };

          const QualityMenuButton = class extends (MenuButton as any) {
            items: any[] = [];
            constructor(playerInstance: any, options: any) {
              super(playerInstance, options);
              this.controlText("Quality");
              this.addClass("vjs-quality-selector");
              this.addClass("vjs-icon-cog");
              this.addClass("vjs-menu-button-popup");
            }

            createItems() {
              const playerInstance = this.player();
              const reps = getVideoRepresentations(playerInstance);
              if (!reps.length) {
                return [
                  new QualityMenuItem(playerInstance, {
                    label: "Auto",
                    selectable: false,
                    selected: true,
                    isAuto: true,
                  }),
                ];
              }
              const { isAuto, activeRep } = getQualitySelection(reps);

              const sorted = reps
                .map((rep, index) => ({
                  rep,
                  height: rep?.height ?? 0,
                  bandwidth: rep?.bandwidth ?? rep?.bitrate ?? 0,
                  index,
                }))
                .sort((left, right) => {
                  if (left.height !== right.height) return right.height - left.height;
                  if (left.bandwidth !== right.bandwidth) return right.bandwidth - left.bandwidth;
                  return left.index - right.index;
                });

              const items = [
                new QualityMenuItem(playerInstance, {
                  label: "Auto",
                  selectable: true,
                  selected: isAuto,
                  isAuto: true,
                }),
              ];

              sorted.forEach(({ rep, height, bandwidth }) => {
                const label = height ? `${height}p` : bandwidth ? `${Math.round(bandwidth / 1000)} kbps` : "Source";
                items.push(
                  new QualityMenuItem(playerInstance, {
                    label,
                    selectable: true,
                    selected: !isAuto && activeRep === rep,
                    rep,
                    isAuto: false,
                  })
                );
              });

              this.items = items;
              return items;
            }

            update() {
              const reps = getVideoRepresentations(this.player());
              if (!reps.length) return;
              const { isAuto, activeRep } = getQualitySelection(reps);
              this.items?.forEach((item) => {
                if (item?.isAuto) {
                  item.selected?.(isAuto);
                } else if (item?.rep) {
                  item.selected?.(activeRep === item.rep);
                }
              });
            }
          };

          videojs.registerComponent(qualityButtonName, QualityMenuButton as any);
        }

        if (!qualityButton && player.controlBar) {
          qualityButton = player.controlBar.addChild(qualityButtonName, {});
          const fullscreenToggle = player.controlBar.getChild("FullscreenToggle");
          if (fullscreenToggle && qualityButton?.el && player.controlBar.el) {
            player.controlBar.el().insertBefore(qualityButton.el(), fullscreenToggle.el());
          }
        }

        qualityButton?.update?.();
      };

      player.ready(() => {
        ensureQualityMenu();
      });
      player.on("loadedmetadata", ensureQualityMenu);
      player.on("loadeddata", ensureQualityMenu);
      player.on("canplay", ensureQualityMenu);
      player.on("play", ensureQualityMenu);
      player.on("qualitychange", ensureQualityMenu);
      player.on("overflowtoggle", () => {
        setIsSettingsOpen((prev) => !prev);
      });
      player.on("piptoggle", () => {
        void handleTogglePip();
      });
    }

    return () => {
      if (playerRef.current) {
        playerRef.current.dispose();
        playerRef.current = null;
      }
      setPlayerElement(null);
      setIsVideoFrameReady(false);
    };
  }, [handleTogglePip, isCustomPlaylistAnnotation, isHls, isVideo]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const handlePlayState = () => setIsPlaying(!player.paused());
    player.on("play", handlePlayState);
    player.on("pause", handlePlayState);
    player.on("ended", handlePlayState);
    player.on("loadedmetadata", handlePlayState);
    handlePlayState();
    return () => {
      player.off("play", handlePlayState);
      player.off("pause", handlePlayState);
      player.off("ended", handlePlayState);
      player.off("loadedmetadata", handlePlayState);
    };
  }, [isVideo, proxiedVideoSrc]);

  const recordPlaybackView = useCallback(async () => {
    if (
      !shouldRecordMediaPlaybackView({
        eventType: "playing",
        isVideo,
        packageId: item?.packageId,
        artifactId: item?.id,
        alreadyRecorded: viewRecordedRef.current,
      }) ||
      !item?.packageId ||
      !item?.id
    ) {
      return;
    }
    const storageKey = buildMediaViewStorageKey({
      workspaceSlug,
      projectId,
      packageId: item.packageId,
      artifactId: item.id,
    });
    if (typeof window !== "undefined") {
      try {
        if (window.sessionStorage.getItem(storageKey)) {
          viewRecordedRef.current = true;
          return;
        }
        window.sessionStorage.setItem(storageKey, "1");
      } catch {}
    }
    viewRecordedRef.current = true;
    try {
      const response = await mediaLibraryService.recordArtifactView(workspaceSlug, projectId, item.packageId, item.id, {
        session_id: getMediaViewerSessionId(),
      });
      if (typeof response.views === "number") {
        handleMediaItemUpdated({
          views: response.views,
          meta: {
            ...(item.meta ?? {}),
            views: response.views,
          },
        });
      }
    } catch {
      // View counting should never interrupt playback.
      console.error("Failed to record media playback view:", workspaceSlug, projectId, item?.packageId, item?.id);
    }
  }, [
    handleMediaItemUpdated,
    isVideo,
    item?.id,
    item?.meta,
    item?.packageId,
    mediaLibraryService,
    projectId,
    workspaceSlug,
  ]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !isVideo) return;
    const handlePlaybackStarted = () => {
      void recordPlaybackView();
    };
    player.on("playing", handlePlaybackStarted);
    return () => {
      player.off("playing", handlePlaybackStarted);
    };
  }, [isVideo, proxiedVideoSrc, recordPlaybackView]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !isVideo) return;

    customPlaylistClockRef.current = createCustomPlaylistClockState();
    customPlaylistTimelineSecondsRef.current = 0;
  }, [customPlaylistDurationSeconds, effectiveVideoSrc, isCustomPlaylistAnnotation, isVideo]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !isVideo || !isCustomPlaylistAnnotation || !customPlaylistDurationSeconds) return;

    const seekBar = getVideoJsSeekBar(player);
    if (!seekBar?.getPercent || !seekBar.getCurrentTime_ || !seekBar.userSeek_) return;

    const originalGetPercent = seekBar.getPercent;
    const originalGetCurrentTime = seekBar.getCurrentTime_;
    const originalUserSeek = seekBar.userSeek_;
    const originalStepBack = seekBar.stepBack;
    const originalStepForward = seekBar.stepForward;

    const getLogicalCurrentTime = () => {
      const clockState = customPlaylistClockRef.current;
      if (!clockState.initialized || player.paused?.() || player.ended?.()) {
        return customPlaylistTimelineSecondsRef.current;
      }

      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const elapsedSeconds = Math.max(0, (now - clockState.wallTimeMs) / 1000);
      const playbackRate = Number(player.playbackRate?.() ?? 1);
      const safePlaybackRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
      return Math.min(customPlaylistDurationSeconds, clockState.timelineSeconds + elapsedSeconds * safePlaybackRate);
    };

    const seekToTimelineSeconds = (seconds: number) => {
      const timelineTargetSeconds = Math.min(customPlaylistDurationSeconds, Math.max(0, seconds));
      const mediaRange = getCustomPlaylistMediaRange(player);
      const mediaTargetSeconds = mapCustomPlaylistTimelineTimeToMedia(
        timelineTargetSeconds,
        customPlaylistDurationSeconds,
        mediaRange.durationSeconds,
        mediaRange.startSeconds,
        customPlaylistSourceRanges
      );

      customPlaylistClockRef.current = {
        initialized: true,
        mediaSeconds: mediaTargetSeconds,
        timelineSeconds: timelineTargetSeconds,
        wallTimeMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
      };
      customPlaylistTimelineSecondsRef.current = timelineTargetSeconds;
      player.currentTime(mediaTargetSeconds);
      setCurrentVideoSeconds(timelineTargetSeconds);
      updateCustomPlaylistPlayerTimeDisplays(player, timelineTargetSeconds, customPlaylistDurationSeconds);
    };

    seekBar.getPercent = () => Math.min(1, Math.max(0, getLogicalCurrentTime() / customPlaylistDurationSeconds));
    seekBar.getCurrentTime_ = getLogicalCurrentTime;
    seekBar.userSeek_ = (mediaSeconds: number) => {
      const mediaDurationSeconds = Number(player.duration?.() ?? 0);
      const seekRatio =
        Number.isFinite(mediaDurationSeconds) && mediaDurationSeconds > 0
          ? Math.min(1, Math.max(0, mediaSeconds / mediaDurationSeconds))
          : 0;
      seekToTimelineSeconds(seekRatio * customPlaylistDurationSeconds);
    };
    seekBar.stepBack = () => seekToTimelineSeconds(getLogicalCurrentTime() - 5);
    seekBar.stepForward = () => seekToTimelineSeconds(getLogicalCurrentTime() + 5);
    seekBar.update?.();

    return () => {
      seekBar.getPercent = originalGetPercent;
      seekBar.getCurrentTime_ = originalGetCurrentTime;
      seekBar.userSeek_ = originalUserSeek;
      seekBar.stepBack = originalStepBack;
      seekBar.stepForward = originalStepForward;
    };
  }, [
    customPlaylistDurationSeconds,
    customPlaylistSourceRanges,
    effectiveVideoSrc,
    isCustomPlaylistAnnotation,
    isVideo,
  ]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !isVideo) return;

    const updateVideoTime = () => {
      const currentTime = Number(player.currentTime?.() ?? 0);
      const duration = Number(player.duration?.() ?? 0);
      const mediaSeconds = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
      const reportedDurationSeconds = Number.isFinite(duration) && duration > 0 ? duration : null;

      if (isCustomPlaylistAnnotation && customPlaylistDurationSeconds) {
        const mediaRange = getCustomPlaylistMediaRange(player);
        const clockResult = updateCustomPlaylistClock({
          durationSeconds: customPlaylistDurationSeconds,
          hasEnded: Boolean(player.ended?.()),
          isPlaying: !player.paused?.() && !player.ended?.(),
          mediaStartSeconds: mediaRange.startSeconds,
          mediaSeconds,
          playbackRate: Number(player.playbackRate?.() ?? 1),
          state: customPlaylistClockRef.current,
          wallTimeMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
        });
        customPlaylistClockRef.current = clockResult.state;
        customPlaylistTimelineSecondsRef.current = clockResult.timelineSeconds;
        setCurrentVideoSeconds(clockResult.timelineSeconds);
        setCurrentVideoDurationSeconds(customPlaylistDurationSeconds);
        updateCustomPlaylistPlayerTimeDisplays(player, clockResult.timelineSeconds, customPlaylistDurationSeconds);
        return;
      }

      setCurrentVideoSeconds(mediaSeconds);
      setCurrentVideoDurationSeconds(reportedDurationSeconds);
    };
    const playerEvents = [
      "durationchange",
      "ended",
      "loadstart",
      "loadedmetadata",
      "pause",
      "play",
      "ratechange",
      "seeked",
      "seeking",
      "timeupdate",
    ];

    playerEvents.forEach((eventName) => player.on(eventName, updateVideoTime));
    updateVideoTime();

    return () => {
      playerEvents.forEach((eventName) => player.off(eventName, updateVideoTime));
    };
  }, [customPlaylistDurationSeconds, effectiveVideoSrc, isCustomPlaylistAnnotation, isVideo, item?.id]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const handleChange = () => setPlayerTick((value) => value + 1);
    player.on("qualitychange", handleChange);
    player.on("ratechange", handleChange);
    return () => {
      player.off("qualitychange", handleChange);
      player.off("ratechange", handleChange);
    };
  }, [isVideo, proxiedVideoSrc]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const handleReady = () => {
      setPlayerTick((value) => value + 1);
      const readyState = Number(player.readyState?.() ?? videoRef.current?.readyState ?? 0);
      if (readyState >= VIDEO_READY_STATE_HAVE_CURRENT_DATA) {
        setIsVideoFrameReady(true);
      }
    };
    const playerEvents = ["loadedmetadata", "loadeddata", "canplay", "playing", "play"];

    playerEvents.forEach((eventName) => player.on(eventName, handleReady));
    handleReady();

    return () => {
      playerEvents.forEach((eventName) => player.off(eventName, handleReady));
    };
  }, [effectiveVideoSrc, isVideo, item?.id]);

  useEffect(() => {
    const player = playerRef.current as any;
    if (!player) return;
    if (!isSettingsOpen) {
      if (inactivityTimeoutRef.current !== null && typeof player.inactivityTimeout === "function") {
        player.inactivityTimeout(inactivityTimeoutRef.current);
        inactivityTimeoutRef.current = null;
      }
      return;
    }

    if (typeof player.inactivityTimeout === "function") {
      if (inactivityTimeoutRef.current === null) {
        inactivityTimeoutRef.current = player.inactivityTimeout();
      }
      player.inactivityTimeout(0);
    }

    const keepControlsActive = () => {
      if (typeof player.userActive === "function") {
        player.userActive(true);
      }
      player.addClass?.("vjs-user-active");
      player.removeClass?.("vjs-user-inactive");
      player.controlBar?.show?.();
    };

    keepControlsActive();
    player.on?.("userinactive", keepControlsActive);
    return () => {
      player.off?.("userinactive", keepControlsActive);
    };
  }, [isSettingsOpen, isVideo, proxiedVideoSrc]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const handlePointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (settingsPanelRef.current?.contains(target)) return;
      if (target.closest(".vjs-overflow-button")) return;
      setIsSettingsOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsSettingsOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isSettingsOpen]);

  useEffect(() => {
    const player = playerRef.current;
    setIsVideoFrameReady(false);
    if (!player || !effectiveVideoSrc) return;
    setCurrentVideoSeconds(0);
    setCurrentVideoDurationSeconds(null);
    customPlaylistClockRef.current = createCustomPlaylistClockState();
    customPlaylistTimelineSecondsRef.current = 0;
    const type = getVideoMimeType(resolvedVideoFormat);
    const source = type ? { src: effectiveVideoSrc, type } : { src: effectiveVideoSrc };
    player.autoplay(isCustomPlaylistAnnotation ? "any" : true);
    player.src(source);
    player.poster(item?.thumbnail ?? "");
  }, [item?.thumbnail, effectiveVideoSrc, isCustomPlaylistAnnotation, resolvedVideoFormat]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !effectiveVideoSrc || !isVideo || isReadOnlyUser) return;
    const video = player.el()?.querySelector("video") ?? videoRef.current;
    if (!video) return;
    const readiness = observeVideoReadiness(video, true, () => beginWorkflow(workspaceSlug, projectId, "playback"));
    player.on("error", readiness.fail);
    return () => {
      if (!player.isDisposed()) player.off("error", readiness.fail);
      readiness.dispose();
    };
  }, [
    item?.thumbnail,
    effectiveVideoSrc,
    isCustomPlaylistAnnotation,
    isHls,
    isReadOnlyUser,
    isVideo,
    projectId,
    resolvedVideoFormat,
    workspaceSlug,
  ]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const tracks = getCaptionTracks(item?.meta);
    const existing = player.remoteTextTracks?.();
    const trackList = existing as { length?: number; item?: (index: number) => TextTrack | null } | undefined;
    const trackCount = typeof trackList?.length === "number" ? trackList.length : 0;
    if (trackCount && typeof trackList?.item === "function") {
      for (let i = trackCount - 1; i >= 0; i -= 1) {
        const track = trackList.item(i);
        if (track) player.removeRemoteTextTrack(track);
      }
    }
    if (!tracks.length) return;
    tracks.forEach((track) => {
      player.addRemoteTextTrack(
        {
          kind: track.kind ?? "captions",
          src: track.src,
          srclang: track.srclang,
          label: track.label ?? "CC",
          default: track.default ?? false,
        },
        false
      );
    });
  }, [item?.meta]);

  useEffect(() => {
    if (!isVideo) return;
    const video = videoRef.current;
    if (!video) return;

    const handleEnterPip = () => {
      const tracks = video.textTracks;
      if (!tracks || tracks.length === 0) return;
      const previousModes: Array<{ track: TextTrack; mode: TPipCaptionMode }> = [];
      for (let i = 0; i < tracks.length; i += 1) {
        const track = tracks[i];
        if (track && (track.kind === "captions" || track.kind === "subtitles")) {
          previousModes.push({ track, mode: track.mode });
          track.mode = "showing";
        }
      }
      pipCaptionModesRef.current = previousModes;
    };

    const handleLeavePip = () => {
      pipCaptionModesRef.current.forEach(({ track, mode }) => {
        try {
          track.mode = mode;
        } catch {}
      });
      pipCaptionModesRef.current = [];
    };

    video.addEventListener("enterpictureinpicture", handleEnterPip);
    video.addEventListener("leavepictureinpicture", handleLeavePip);
    return () => {
      video.removeEventListener("enterpictureinpicture", handleEnterPip);
      video.removeEventListener("leavepictureinpicture", handleLeavePip);
    };
  }, [isVideo]);

  const handleOverlayToggle = useCallback(() => {
    const player = playerRef.current;
    if (!player) return;
    if (player.paused()) {
      Promise.resolve(player.play?.()).catch(() => undefined);
    } else {
      player.pause?.();
    }
  }, []);

  const handleOverlaySeek = useCallback(
    (delta: number) => {
      const player = playerRef.current;
      if (!player) return;

      if (isCustomPlaylistAnnotation && customPlaylistDurationSeconds) {
        const mediaRange = getCustomPlaylistMediaRange(player);
        const timelineTargetSeconds = Math.min(customPlaylistDurationSeconds, Math.max(0, currentVideoSeconds + delta));
        const mediaTargetSeconds = mapCustomPlaylistTimelineTimeToMedia(
          timelineTargetSeconds,
          customPlaylistDurationSeconds,
          mediaRange.durationSeconds,
          mediaRange.startSeconds,
          customPlaylistSourceRanges
        );
        customPlaylistClockRef.current = {
          initialized: true,
          mediaSeconds: mediaTargetSeconds,
          timelineSeconds: timelineTargetSeconds,
          wallTimeMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
        };
        customPlaylistTimelineSecondsRef.current = timelineTargetSeconds;
        player.currentTime(mediaTargetSeconds);
        setCurrentVideoSeconds(timelineTargetSeconds);
        updateCustomPlaylistPlayerTimeDisplays(player, timelineTargetSeconds, customPlaylistDurationSeconds);
        return;
      }

      const current = player.currentTime() ?? 0;
      const seekable = player.seekable && player.seekable();
      let target = current + delta;
      const duration = player.duration?.();
      if (typeof duration === "number" && Number.isFinite(duration) && duration > 0) {
        target = Math.min(duration, Math.max(0, target));
      } else if (seekable && seekable.length) {
        const start = seekable.start(0);
        const end = seekable.end(0);
        target = Math.min(end, Math.max(start, target));
      } else {
        target = Math.max(0, target);
      }
      player.currentTime(target);
    },
    [currentVideoSeconds, customPlaylistDurationSeconds, customPlaylistSourceRanges, isCustomPlaylistAnnotation]
  );

  const qualityOptions = useMemo(() => {
    const player = playerRef.current as any;
    if (!player) {
      return [{ key: "auto", label: "Auto", isAuto: true, selected: true, rep: null }];
    }
    const reps = getVideoRepresentations(player);
    if (!reps.length) {
      return [{ key: "auto", label: "Auto", isAuto: true, selected: true, rep: null, disabled: true }];
    }
    const { isAuto, activeRep } = getQualitySelection(reps);
    const sorted = reps
      .map((rep, index) => ({
        rep,
        height: rep?.height ?? 0,
        bandwidth: rep?.bandwidth ?? rep?.bitrate ?? 0,
        index,
      }))
      .sort((left, right) => {
        if (left.height !== right.height) return right.height - left.height;
        if (left.bandwidth !== right.bandwidth) return right.bandwidth - left.bandwidth;
        return left.index - right.index;
      });
    const items: Array<{
      key: string;
      label: string;
      isAuto: boolean;
      selected: boolean;
      rep: any;
      disabled?: boolean;
    }> = [];
    const fallbackSelected = qualitySelection === null ? (isAuto ? "auto" : null) : qualitySelection;
    if (sorted.length > 1) {
      items.push({
        key: "auto",
        label: "Auto",
        isAuto: true,
        selected: fallbackSelected === "auto" || (qualitySelection === null && isAuto),
        rep: null,
      });
    }
    sorted.forEach(({ rep, height, bandwidth }) => {
      const label = height ? `${height}p` : bandwidth ? `${Math.round(bandwidth / 1000)} kbps` : "Source";
      const key = `${label}-${bandwidth}-${height}-${rep?.id ?? ""}`;
      const isSelected = qualitySelection === key || (qualitySelection === null && !isAuto && activeRep === rep);
      items.push({
        key,
        label,
        isAuto: false,
        selected: isSelected,
        rep,
      });
    });
    if (sorted.length === 1 && !items.some((item) => item.selected)) {
      items[0].selected = true;
    }
    return items;
  }, [playerTick, qualitySelection]);

  const playbackRates = useMemo(() => {
    const player = playerRef.current as any;
    const rates = player?.playbackRates?.();
    return Array.isArray(rates) && rates.length ? rates : [0.5, 0.75, 1, 1.25, 1.5, 2];
  }, [playerTick]);

  const currentPlaybackRate = useMemo(() => {
    const player = playerRef.current as any;
    const rate = player?.playbackRate?.();
    return typeof rate === "number" ? rate : 1;
  }, [playerTick]);

  const handleQualitySelect = useCallback((option: { isAuto: boolean; rep: any; key?: string }) => {
    const player = playerRef.current as any;
    if (!player) return;
    const reps = getVideoRepresentations(player);
    if (!reps.length) return;
    if (option.isAuto) {
      reps.forEach((rep) => rep?.enabled?.(true));
      setQualitySelection("auto");
    } else {
      reps.forEach((rep) => rep?.enabled?.(rep === option.rep));
      if (option.key) setQualitySelection(option.key);
    }
    player.trigger("qualitychange");
    setPlayerTick((value) => value + 1);
  }, []);

  const handlePlaybackRate = useCallback((rate: number) => {
    const player = playerRef.current as any;
    if (!player) return;
    player.playbackRate(rate);
    setPlayerTick((value) => value + 1);
  }, []);
  const handleVideoTimelineSeek = useCallback(
    (seconds: number) => {
      const player = playerRef.current;
      if (!player || !Number.isFinite(seconds)) return;

      const mediaDurationSeconds = Number(player.duration?.() ?? 0);
      const timelineTargetSeconds =
        isCustomPlaylistAnnotation && customPlaylistDurationSeconds
          ? Math.min(customPlaylistDurationSeconds, Math.max(0, seconds))
          : Math.max(0, seconds);
      let mediaTargetSeconds = timelineTargetSeconds;

      if (isCustomPlaylistAnnotation && customPlaylistDurationSeconds) {
        const mediaRange = getCustomPlaylistMediaRange(player);
        mediaTargetSeconds = mapCustomPlaylistTimelineTimeToMedia(
          timelineTargetSeconds,
          customPlaylistDurationSeconds,
          mediaRange.durationSeconds,
          mediaRange.startSeconds,
          customPlaylistSourceRanges
        );
        customPlaylistClockRef.current = {
          initialized: true,
          mediaSeconds: mediaTargetSeconds,
          timelineSeconds: timelineTargetSeconds,
          wallTimeMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
        };
        customPlaylistTimelineSecondsRef.current = timelineTargetSeconds;
        updateCustomPlaylistPlayerTimeDisplays(player, timelineTargetSeconds, customPlaylistDurationSeconds);
      } else if (Number.isFinite(mediaDurationSeconds) && mediaDurationSeconds > 0) {
        mediaTargetSeconds = Math.min(mediaDurationSeconds, timelineTargetSeconds);
      }

      player.currentTime(mediaTargetSeconds);
      setCurrentVideoSeconds(timelineTargetSeconds);
    },
    [customPlaylistDurationSeconds, customPlaylistSourceRanges, isCustomPlaylistAnnotation]
  );
  const handleNarrationLockChange = useCallback((locked: boolean) => {
    narrationLockRef.current = locked;
    setIsNarrationRecordingLocked(locked);
    const player = playerRef.current;
    if (!player || player.isDisposed()) return;
    if (locked) {
      if (previousPlayerControlsRef.current === null) previousPlayerControlsRef.current = Boolean(player.controls());
      player.controls(false);
    } else if (previousPlayerControlsRef.current !== null) {
      player.controls(previousPlayerControlsRef.current);
      previousPlayerControlsRef.current = null;
    }
  }, []);
  const getNarrationCurrentTime = useCallback(() => {
    const player = playerRef.current;
    if (!player || player.isDisposed()) return 0;
    if (isCustomPlaylistAnnotation && customPlaylistDurationSeconds) {
      const mediaRange = getCustomPlaylistMediaRange(player);
      return updateCustomPlaylistClock({
        durationSeconds: customPlaylistDurationSeconds,
        hasEnded: Boolean(player.ended()),
        isPlaying: !player.paused() && !player.ended(),
        mediaStartSeconds: mediaRange.startSeconds,
        mediaSeconds: Number(player.currentTime() ?? 0),
        playbackRate: Number(player.playbackRate() ?? 1),
        state: customPlaylistClockRef.current,
        wallTimeMs: performance.now(),
      }).timelineSeconds;
    }
    return Number(player.currentTime() ?? 0);
  }, [customPlaylistDurationSeconds, isCustomPlaylistAnnotation]);
  const handleAnnotationPause = useCallback(() => {
    const player = playerRef.current;
    player?.pause?.();
  }, []);
  const handleAnnotationPlay = useCallback(() => {
    const player = playerRef.current;
    return player?.play?.();
  }, []);
  const handleOpenVideoAnnotationWorkspace = useCallback(() => {
    if (isReadOnlyUser) return;
    const player = playerRef.current;

    if (!isCustomPlaylistAnnotation) player?.pause?.();
    setHasUnsavedVideoAnnotationChanges(false);
    setIsVideoAnnotationWorkspaceOpen(true);
    setVideoAnnotationWorkspaceActivationKey((currentValue) => currentValue + 1);
  }, [isCustomPlaylistAnnotation, isReadOnlyUser]);
  const handleRegisterVideoAnnotationSaveHandler = useCallback((saveAnnotations: (() => Promise<boolean>) | null) => {
    videoAnnotationSaveBeforeCloseRef.current = saveAnnotations;
  }, []);
  const handleCloseVideoAnnotationWorkspace = useCallback(async () => {
    const saveAnnotations = videoAnnotationSaveBeforeCloseRef.current;
    if (saveAnnotations) {
      const canClose = await saveAnnotations();
      if (!canClose) return false;
    }

    const player = playerRef.current;

    setIsVideoAnnotationMode(false);
    setHasUnsavedVideoAnnotationChanges(false);
    player?.controls?.(true);
    if (shouldOpenVideoAnnotationWorkspaceFromQuery) {
      router.push(backHref);
      return true;
    }

    setIsVideoAnnotationWorkspaceOpen(false);
    return true;
  }, [backHref, router, shouldOpenVideoAnnotationWorkspaceFromQuery]);
  const handleDiscardVideoAnnotationWorkspace = useCallback(() => {
    if (narrationLockRef.current) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Recording in progress",
        message: "Stop recording before leaving the editor.",
      });
      return;
    }
    const player = playerRef.current;

    setIsVideoAnnotationMode(false);
    setHasUnsavedVideoAnnotationChanges(false);
    player?.controls?.(true);
    if (shouldOpenVideoAnnotationWorkspaceFromQuery) {
      router.push(backHref);
      return;
    }

    setIsVideoAnnotationWorkspaceOpen(false);
  }, [backHref, router, shouldOpenVideoAnnotationWorkspaceFromQuery]);
  const handleAnnotationModeChange = useCallback((enabled: boolean) => {
    setIsVideoAnnotationMode(enabled);

    const player = playerRef.current;
    player?.controls?.(true);
  }, []);
  const persistVideoAnnotations = useCallback(
    async (annotations: TCustomPlaylistAnnotation[]) => {
      if (isReadOnlyUser) throw new Error("This program is read-only.");
      const updateSavedMedia = (updates: Partial<TMediaItem>) => {
        if (currentCardMediaKeyRef.current === cardMediaKey) handleMediaItemUpdated(updates);
      };
      if (!item?.packageId || !item.id) {
        throw new Error("Uploaded video annotations can only be saved on media library videos.");
      }

      if (isCustomPlaylistAnnotation && customPlaylistIdParam.trim()) {
        const playlistId = customPlaylistIdParam.trim();
        const annotationViewKey = annotationViewKeyParam.trim() || `custom-playlist:${playlistId}`;
        const updatedEvent = await mediaLibraryService.updateEventVideoAnnotations(
          workspaceSlug,
          projectId,
          item.packageId,
          item.id,
          {
            annotations,
            device_id: annotationDeviceIdParam,
            stream_id: annotationStreamIdParam,
            stream_name: annotationStreamParam,
            view_key: annotationViewKey,
          }
        );
        const updatedAnnotations = getSgEventMediaReferenceAnnotations(item.meta ?? {}, {
          eventPayload: updatedEvent.eventPayload,
          viewKey: annotationViewKey,
        });
        const nextAnnotations = updatedAnnotations.length > 0 ? updatedAnnotations : annotations;
        updateSavedMedia({
          isAnnotated: nextAnnotations.length > 0,
          meta: {
            ...(item.meta ?? {}),
            annotations: nextAnnotations,
            annotation_count: nextAnnotations.length,
            annotationViewKey,
            has_annotations: nextAnnotations.length > 0,
          },
        });

        return nextAnnotations;
      }

      const annotationViewKey = buildSgEventAnnotationViewKey({
        deviceId: annotationDeviceIdParam,
        streamId: annotationStreamIdParam,
        streamName: annotationStreamParam,
        viewKey: annotationViewKeyParam,
        videoSrc: annotationVideoSrcParam,
      });
      if (shouldOpenVideoAnnotationWorkspaceFromQuery && annotationViewKey) {
        const updatedEvent = await mediaLibraryService.updateEventVideoAnnotations(
          workspaceSlug,
          projectId,
          item.packageId,
          item.id,
          {
            annotations,
            device_id: annotationDeviceIdParam,
            stream_id: annotationStreamIdParam,
            stream_name: annotationStreamParam,
            view_key: annotationViewKey,
          }
        );
        const updatedAnnotations = getSgEventMediaReferenceAnnotations(item.meta ?? {}, {
          deviceId: annotationDeviceIdParam,
          eventPayload: updatedEvent.eventPayload,
          streamId: annotationStreamIdParam,
          streamName: annotationStreamParam,
          title: annotationViewParam,
          viewKey: annotationViewKey,
          videoSrc: annotationVideoSrcParam,
        });
        const nextAnnotations = updatedAnnotations.length > 0 ? updatedAnnotations : annotations;
        const annotationCount = nextAnnotations.length;
        updateSavedMedia({
          isAnnotated: annotationCount > 0,
          meta: {
            ...(item.meta ?? {}),
            annotations: nextAnnotations,
            annotation_count: annotationCount,
            annotationViewKey,
            has_annotations: annotationCount > 0,
          },
        });

        return nextAnnotations;
      }

      const nextMeta = {
        ...(item.meta ?? {}),
        annotations,
        annotation_count: annotations.length,
        has_annotations: annotations.length > 0,
      };

      await mediaLibraryService.updateManifestArtifacts(workspaceSlug, projectId, item.packageId, {
        artifact_id: item.id,
        artifact: {
          meta: nextMeta,
        },
      });
      updateSavedMedia({ isAnnotated: annotations.length > 0, meta: nextMeta });

      return annotations;
    },
    [
      cardMediaKey,
      annotationDeviceIdParam,
      annotationStreamIdParam,
      annotationStreamParam,
      annotationVideoSrcParam,
      annotationViewKeyParam,
      annotationViewParam,
      customPlaylistIdParam,
      handleMediaItemUpdated,
      isCustomPlaylistAnnotation,
      item?.id,
      item?.meta,
      item?.packageId,
      mediaLibraryService,
      projectId,
      shouldOpenVideoAnnotationWorkspaceFromQuery,
      isReadOnlyUser,
      workspaceSlug,
    ]
  );
  const handleSaveVideoAnnotations = useCallback(
    async (annotations: TCustomPlaylistAnnotation[]) => {
      setSavingAnnotationsFor(cardMediaKey);
      try {
        return await persistVideoAnnotations(annotations);
      } finally {
        setSavingAnnotationsFor((current) => (current === cardMediaKey ? null : current));
      }
    },
    [cardMediaKey, persistVideoAnnotations]
  );
  const canAnnotateCurrentVideo = !isReadOnlyUser && isVideo && Boolean(item?.packageId && item.id);
  const isFocusedVideoAnnotationWorkspace = !isReadOnlyUser && isVideo && isVideoAnnotationWorkspaceOpen;

  useEffect(() => {
    if (!shouldOpenVideoAnnotationWorkspaceFromQuery || !canAnnotateCurrentVideo) return;

    handleOpenVideoAnnotationWorkspace();
  }, [canAnnotateCurrentVideo, handleOpenVideoAnnotationWorkspace, shouldOpenVideoAnnotationWorkspaceFromQuery]);

  useEffect(() => {
    if (!isFocusedVideoAnnotationWorkspace || typeof window === "undefined") return;

    const guardStateKey = "planeVideoAnnotationBackGuard";
    const getHistoryState = () => {
      const state = window.history.state;
      return state && typeof state === "object" ? (state as Record<string, unknown>) : {};
    };
    const pushGuardState = () => {
      const state = getHistoryState();
      if (state[guardStateKey] === true) return;

      window.history.pushState({ ...state, [guardStateKey]: true }, "", window.location.href);
    };

    pushGuardState();

    const handleBrowserBack = (event: PopStateEvent) => {
      const state = event.state;
      const isGuardState = Boolean(state && typeof state === "object" && guardStateKey in state);
      if (isGuardState) return;

      if (hasUnsavedVideoAnnotationChanges) {
        setVideoAnnotationBackPromptKey((currentValue) => currentValue + 1);
        pushGuardState();
        return;
      }

      handleDiscardVideoAnnotationWorkspace();
    };

    window.addEventListener("popstate", handleBrowserBack);
    return () => {
      window.removeEventListener("popstate", handleBrowserBack);
    };
  }, [handleDiscardVideoAnnotationWorkspace, hasUnsavedVideoAnnotationChanges, isFocusedVideoAnnotationWorkspace]);

  if (!item && isLoading) {
    return (
      <div className="rounded-lg border border-custom-border-200 bg-custom-background-100 p-6 text-center text-sm text-custom-text-300">
        <div className="flex flex-col items-center gap-2">
          <LogoSpinner />
          <span>Loading media...</span>
        </div>
      </div>
    );
  }

  if (!item) {
    return (
      <div className="rounded-lg border border-dashed border-custom-border-200 bg-custom-background-100 p-6 text-center text-sm text-custom-text-300">
        Media not found.
      </div>
    );
  }
  const createdBy = getMetaString(meta, ["created_by", "createdBy"], "");
  const createdByLabel = (createdBy ? (getUserDetails(createdBy)?.display_name ?? createdBy) : "") || item.author;
  const canAnnotateUploadedVideo = canAnnotateCurrentVideo;
  const showCreateCard =
    isVideo && !isSgEventAsset && !isEventMediaItem(rawItem) && !isCustomPlaylistAnnotation && Boolean(item.packageId);
  const canCreateCard = canCreateUploadedVideoCard({
    isVideo,
    isEvent: isSgEventAsset,
    packageId: item.packageId,
    artifactId: item.id,
    annotations: item.meta?.annotations,
    hasUnsavedChanges: hasUnsavedVideoAnnotationChanges,
    isSaving: savingAnnotationsFor === cardMediaKey,
    isRecording: isNarrationRecordingLocked,
  });

  if (isSgEventAsset && !(shouldOpenVideoAnnotationWorkspaceFromQuery && isVideo)) {
    return (
      <SgEventDetailPage
        enableMatrixView
        defaultTagViewMode="list"
        showTagListActions={false}
        workspaceSlug={workspaceSlug}
        projectId={projectId}
        mediaItem={item}
        fallbackBackHref={backHref}
        onBack={() => router.push(backHref)}
      />
    );
  }

  return (
    <div
      className={`vertical-scrollbar scrollbar-md relative h-full w-full overflow-x-hidden overflow-y-auto ${isFocusedVideoAnnotationWorkspace ? "" : "lg:overflow-hidden"}`}
    >
      {creatingCardFor === cardMediaKey && showCreateCard && (
        <UploadedVideoCreateCard
          key={cardMediaKey}
          item={item}
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          durationSeconds={currentVideoDurationSeconds}
          onClose={() => setCreatingCardFor(null)}
        />
      )}
      <div
        className={[
          "flex min-h-full flex-col lg:h-full lg:min-h-0",
          isFocusedVideoAnnotationWorkspace ? "gap-2 px-2 py-2" : "gap-6 px-3 py-3 lg:gap-4",
        ].join(" ")}
      >
        {!isFocusedVideoAnnotationWorkspace ? (
          <div className="flex items-center justify-between gap-4">
            <Link
              href={backHref}
              className="inline-flex items-center gap-2 rounded-full px-4 py-1 text-xs text-custom-text-300 hover:text-custom-text-100"
            >
              <ArrowLeft className="size-md h-3.2 w-3.2" />
            </Link>

            {/* Currently not using this section */}

            {/* <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-md border border-custom-border-200 bg-custom-background-100 px-1 py-1 text-[11px] text-custom-text-300">
            <button
              type="button"
              className="rounded-full border border-custom-border-200 px-3 py-1 hover:text-custom-text-100"
            >
              View 1
            </button>
            <button
              type="button"
              className="rounded-full border border-custom-border-200 px-3 py-1 hover:text-custom-text-100"
            >
              View 2
            </button>
            <button
              type="button"
              className="rounded-full border border-custom-border-200 px-3 py-1 hover:text-custom-text-100"
            >
              View 3
            </button>
          </div>
        </div> */}
          </div>
        ) : null}

        <div
          className={[
            "grid",
            isFocusedVideoAnnotationWorkspace
              ? "min-h-0 flex-1 gap-0"
              : "gap-6 lg:min-h-0 lg:flex-1 lg:grid-cols-[2fr_1fr] lg:gap-0",
          ].join(" ")}
        >
          <div
            className={[
              "flex flex-col",
              isFocusedVideoAnnotationWorkspace ? "h-full min-h-0 w-full gap-2" : "gap-6 lg:min-h-0",
            ].join(" ")}
          >
            <MediaDetailPreview
              item={item}
              isVideo={isVideo}
              isImageZoomOpen={isImageZoomOpen}
              setIsImageZoomOpen={setIsImageZoomOpen}
              videoRef={videoRef}
              isPlaying={isPlaying}
              canAnnotateVideo={canAnnotateUploadedVideo}
              isVideoAnnotationMode={isVideoAnnotationMode}
              isVideoAnnotationWorkspaceOpen={isFocusedVideoAnnotationWorkspace}
              hasUnsavedVideoAnnotationChanges={hasUnsavedVideoAnnotationChanges}
              isNarrationRecordingLocked={isNarrationRecordingLocked}
              onOverlayToggle={handleOverlayToggle}
              onOverlaySeek={handleOverlaySeek}
              onOpenVideoAnnotationWorkspace={handleOpenVideoAnnotationWorkspace}
              onCloseVideoAnnotationWorkspace={handleCloseVideoAnnotationWorkspace}
              onDiscardVideoAnnotationWorkspace={handleDiscardVideoAnnotationWorkspace}
              videoAnnotationBackPromptKey={videoAnnotationBackPromptKey}
              isSettingsOpen={isSettingsOpen}
              onCloseSettings={() => setIsSettingsOpen(false)}
              qualityOptions={qualityOptions}
              playbackRates={playbackRates}
              currentPlaybackRate={currentPlaybackRate}
              onSelectQuality={handleQualitySelect}
              onSelectRate={handlePlaybackRate}
              settingsPanelRef={settingsPanelRef}
              playerElement={playerElement}
              crossOrigin={crossOrigin}
              onVideoAnnotationPropertiesElementChange={setVideoAnnotationPropertiesElement}
              onVideoAnnotationToolbarElementChange={setVideoAnnotationToolbarElement}
              onVideoTimelineElementChange={setVideoTimelineElement}
              showVideoTimeline={isFocusedVideoAnnotationWorkspace}
              videoAnnotationContent={
                isVideo && isVideoFrameReady ? (
                  <VideoAnnotationEditor
                    key={`${item.packageId ?? ""}:${item.id}:${annotationViewKeyParam}:${customPlaylistIdParam}:${annotationSessionParam}`}
                    annotationKey={`${item.packageId ?? ""}:${item.id}:${annotationViewKeyParam}:${customPlaylistIdParam}:${annotationSessionParam}`}
                    annotations={item.meta?.annotations}
                    autoEnableAnnotationModeKey={
                      isFocusedVideoAnnotationWorkspace ? videoAnnotationWorkspaceActivationKey : undefined
                    }
                    canEdit={!isReadOnlyUser && isFocusedVideoAnnotationWorkspace && Boolean(item.packageId && item.id)}
                    currentTime={currentVideoSeconds}
                    getCurrentTime={getNarrationCurrentTime}
                    videoElement={playerElement?.querySelector("video") ?? videoRef.current}
                    onRecordingLockChange={handleNarrationLockChange}
                    durationSeconds={currentVideoDurationSeconds}
                    enableAnnotationTransforms
                    enableTextTool
                    fitToVideoBounds
                    isPlaying={isPlaying}
                    modeResetKey={`${item.id}:${annotationViewKeyParam}:${customPlaylistIdParam}:${annotationSessionParam}:${
                      isFocusedVideoAnnotationWorkspace ? "open" : "closed"
                    }`}
                    onModeChange={handleAnnotationModeChange}
                    onRegisterSaveHandler={handleRegisterVideoAnnotationSaveHandler}
                    onUnsavedChangesChange={setHasUnsavedVideoAnnotationChanges}
                    onRequestPause={handleAnnotationPause}
                    onRequestPlay={handleAnnotationPlay}
                    onSave={handleSaveVideoAnnotations}
                    onSeek={handleVideoTimelineSeek}
                    playbackRate={currentPlaybackRate}
                    propertyHostElement={isFocusedVideoAnnotationWorkspace ? videoAnnotationPropertiesElement : null}
                    toolbarHostElement={isFocusedVideoAnnotationWorkspace ? videoAnnotationToolbarElement : null}
                    showTimeline={isFocusedVideoAnnotationWorkspace}
                    timelineHeaderAction={
                      showCreateCard ? (
                        <Button
                          unstyled
                          type="button"
                          onClick={() => {
                            if (hasUnsavedVideoAnnotationChanges) {
                              setToast({
                                type: TOAST_TYPE.ERROR,
                                title: "Save changes before creating a card",
                                message: "Save your video annotations, then try again.",
                              });
                              return;
                            }
                            if (!canCreateCard) return;
                            playerRef.current?.pause?.();
                            setCreatingCardFor(cardMediaKey);
                          }}
                          disabled={!canCreateCard && !hasUnsavedVideoAnnotationChanges}
                          className="sg-matrix-workspace inline-flex h-7 w-[168px] shrink-0 items-center justify-center gap-1.5 rounded-[4px] border border-[var(--sg-matrix-grid-border)] bg-[var(--sg-matrix-selected-nav)] text-[10px] font-normal text-[var(--sg-matrix-primary-blue)] transition-colors hover:border-[var(--sg-matrix-active-border)] hover:bg-[var(--sg-matrix-hover)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sg-matrix-active-border)] disabled:cursor-not-allowed disabled:text-[var(--sg-matrix-text-secondary)] disabled:opacity-60"
                          title={
                            hasUnsavedVideoAnnotationChanges
                              ? "Save changes before creating a card"
                              : canCreateCard
                                ? "Create a card from this video"
                                : "Save or fix your annotations before creating a card"
                          }
                        >
                          <ClipboardList className="h-3.5 w-3.5" />
                          Create Card
                        </Button>
                      ) : null
                    }
                    thumbnailUrl={item.thumbnail}
                    timelineHostElement={isFocusedVideoAnnotationWorkspace ? videoTimelineElement : null}
                  />
                ) : null
              }
              effectiveImageSrc={effectiveImageSrc}
              isUnsupportedDocument={isUnsupportedDocument}
              isBinaryDocument={isBinaryDocument}
              isDocumentPreviewLoading={isDocumentPreviewLoading}
              documentPreviewError={documentPreviewError}
              documentPreviewHtml={documentPreviewHtml}
              sanitizedDocumentPreviewHtml={sanitizedDocumentPreviewHtml}
              documentPreviewUrl={documentPreviewUrl}
              isTextDocument={isTextDocument}
              isTextPreviewLoading={isTextPreviewLoading}
              textPreviewError={textPreviewError}
              textPreview={textPreview}
              effectiveDocumentSrc={effectiveDocumentSrc}
              description={item.description ?? null}
              createdByLabel={createdByLabel}
              createdAt={item.createdAt}
            />
          </div>
          {isVideo ? (
            <style jsx global>
              {PLAYER_STYLE}
            </style>
          ) : null}

          {!isFocusedVideoAnnotationWorkspace ? (
            <MediaDetailSidebar
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              item={item}
              onMediaItemUpdated={handleMediaItemUpdated}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default MediaDetailPage;

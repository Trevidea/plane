import { useEffect, useRef, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { Dialog } from "@headlessui/react";
import { Button, CustomSelect, EModalWidth, Input, Loader, ModalCore, TextArea } from "@plane/ui";
import { useResolvedMediaSources } from "ce/features/media-library/hooks/media-detail-hooks";
import { useMediaLibraryItem } from "ce/features/media-library/hooks/use-media-library-item";
import { useMediaLibraryItems } from "ce/features/media-library/hooks/use-media-library-items";
import type { TMediaItem } from "ce/features/media-library/types/media-library.types";
import { CoachingCardClipUpload } from "./coaching-card-clip-upload";
import type { CoachingCardDetailClip } from "./coaching-card-clips-model";
import {
  COACHING_CLIP_TYPES,
  clipTypeConfig,
  parseClipTime,
  resolveCoachingClipSource,
} from "./coaching-card-clips-model";
import { getArchivedHlsBaseUrl } from "./sg-event-detail-page/utils";

const LIBRARY_PAGE_SIZE = 25;

// Uses the same project library query and media resolution as the existing media UI.
const LibrarySourcePicker = ({
  workspaceSlug,
  projectId,
  onSelect,
}: {
  workspaceSlug: string;
  projectId: string;
  onSelect: (item: TMediaItem) => void;
}) => {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const { items, isLoading, hasError } = useMediaLibraryItems(workspaceSlug, projectId, refreshKey);
  const search = query.trim().toLowerCase();
  // Paginate after filtering so documents and poster artifacts cannot fill a page of video choices.
  const videos = items.filter(
    (entry) =>
      entry.mediaType === "video" &&
      Boolean(entry.videoSrc) &&
      (entry.title.toLowerCase().includes(search) || entry.id.toLowerCase().includes(search))
  );
  const visibleVideos = videos.slice((page - 1) * LIBRARY_PAGE_SIZE, page * LIBRARY_PAGE_SIZE);
  return (
    <div className="space-y-2">
      <Input
        className="w-full text-custom-text-100"
        aria-label="Search project videos"
        value={query}
        placeholder="Search project videos…"
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(1);
        }}
      />
      {isLoading && (
        <Loader>
          <Loader.Item width="100%" height="28px" />
        </Loader>
      )}
      {hasError && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="alert" className="text-xs text-custom-text-300">
            Unable to load videos from the media library.
          </p>
          <Button variant="neutral-primary" size="sm" type="button" onClick={() => setRefreshKey((value) => value + 1)}>
            Retry
          </Button>
        </div>
      )}
      {!isLoading &&
        !hasError &&
        (visibleVideos.length ? (
          <>
            <CustomSelect
              input
              closeOnSelect
              value=""
              label="Select project video"
              onChange={(id: string) => {
                const item = visibleVideos.find((entry) => entry.id === id);
                if (item) onSelect(item);
              }}
              optionsClassName="z-50"
            >
              {visibleVideos.map((entry) => (
                <CustomSelect.Option key={entry.id} value={entry.id}>
                  {entry.title}
                </CustomSelect.Option>
              ))}
            </CustomSelect>
            {videos.length > LIBRARY_PAGE_SIZE && (
              <div className="flex gap-2">
                <Button
                  variant="link-primary"
                  size="sm"
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="link-primary"
                  size="sm"
                  type="button"
                  disabled={page * LIBRARY_PAGE_SIZE >= videos.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        ) : (
          <p role="status" className="text-xs text-custom-text-300">
            No videos found. Try another search or upload a new video.
          </p>
        ))}
    </div>
  );
};

const LibraryVideoSelection = ({
  item,
  onSelect,
}: {
  item: TMediaItem;
  onSelect: (source: Partial<CoachingCardDetailClip>) => void;
}) => {
  const { effectiveVideoSrc } = useResolvedMediaSources({
    item,
    meta: item.meta ?? {},
    documentFormat: item.format,
    normalizedAction: (item.action ?? "").toLowerCase(),
  });
  useEffect(() => {
    if (!effectiveVideoSrc) return;
    onSelect({
      sourceUrl: effectiveVideoSrc,
      sourceName: item.title,
      thumbnail: item.thumbnail || null,
      sourceMedia: item.packageId ? { package_id: item.packageId, artifact_id: item.id } : undefined,
      playbackMode: "source",
    });
  }, [effectiveVideoSrc, item, onSelect]);

  return null;
};

export const CoachingCardAddClip = ({
  onClose,
  onAdd,
  initialClip,
  currentClip,
  sources = [],
  getPosition,
  workspaceSlug,
  projectId,
  cardId,
  saving = false,
  capturedRange,
}: {
  onClose: () => void;
  onAdd: (clip: CoachingCardDetailClip, requestId: string) => Promise<void> | void;
  initialClip?: CoachingCardDetailClip;
  currentClip?: CoachingCardDetailClip;
  sources?: CoachingCardDetailClip[];
  getPosition?: () => number;
  workspaceSlug?: string;
  projectId?: string;
  cardId?: string;
  saving?: boolean;
  capturedRange?: { start: number; end: number | null };
}) => {
  // Existing footage is inherited only when editing or explicitly adding a captured range.
  const base = initialClip || (capturedRange ? currentClip : undefined);
  const showClipDetails = Boolean(initialClip || capturedRange);
  const requestId = useRef(crypto.randomUUID());
  const libraryButton = useRef<HTMLButtonElement>(null);
  const [title, setTitle] = useState(initialClip?.title || "");
  const [url, setUrl] = useState(base?.sourceUrl || "");
  const [source, setSource] = useState<Partial<CoachingCardDetailClip>>(base || {});
  const [sourceKey, setSourceKey] = useState(base?.key || "");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryVideo, setLibraryVideo] = useState<TMediaItem>();
  const [start, setStart] = useState(
    String(initialClip?.startSeconds ?? capturedRange?.start ?? base?.startSeconds ?? "0")
  );
  const [end, setEnd] = useState(String(initialClip?.endSeconds ?? capturedRange?.end ?? base?.endSeconds ?? ""));
  const [type, setType] = useState(initialClip?.clipType || "coach_added");
  const [note, setNote] = useState(initialClip?.note || "");
  const [sourceName, setSourceName] = useState(base?.sourceName || "");
  const [period, setPeriod] = useState(initialClip?.period || "");
  const [clock, setClock] = useState(initialClip?.gameClock || "");
  const [tags, setTags] = useState(initialClip?.tags?.join(", ") || "");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploadPending, setUploadPending] = useState(false);
  const busy = saving || submitting;
  const { item: sourceItem } = useMediaLibraryItem(
    workspaceSlug,
    projectId,
    source.sourceMedia?.artifact_id,
    undefined,
    source.sourceMedia?.package_id
  );
  const { effectiveVideoSrc: mediaSourceUrl } = useResolvedMediaSources({
    item: sourceItem?.id === source.sourceMedia?.artifact_id ? sourceItem : null,
    meta: sourceItem?.meta ?? {},
    documentFormat: sourceItem?.format ?? "",
    normalizedAction: sourceItem?.action ?? "",
  });
  const resolvedSourceUrl =
    (source.sourceMedia && sourceItem?.id === source.sourceMedia.artifact_id ? mediaSourceUrl : "") ||
    resolveCoachingClipSource(url, getArchivedHlsBaseUrl());
  const submitHint = uploadPending
    ? "Wait for the upload to finish."
    : libraryVideo
      ? "Preparing the selected video…"
      : !resolvedSourceUrl
        ? "Choose a video source."
        : !title.trim()
          ? "Enter a clip title."
          : "";
  const selectSource = (next: Partial<CoachingCardDetailClip>) => {
    setError("");
    setSource(next);
    setUrl(next.sourceUrl || "");
    setSourceName(next.sourceName || next.title || "");
    setStart(String(next.startSeconds ?? 0));
    setEnd(String(next.endSeconds ?? ""));
    setPeriod(next.period || "");
    setClock(next.gameClock || "");
    setLibraryOpen(false);
    setLibraryVideo(undefined);
  };
  const readDraft = (): CoachingCardDetailClip | null => {
    if (!title.trim()) {
      setError("Enter a clip title.");
      return null;
    }
    const startSeconds = parseClipTime(start);
    const endSeconds = end.trim() ? parseClipTime(end) : null;
    const resolved = resolvedSourceUrl;
    let parsed: URL;
    try {
      parsed = new URL(resolved, window.location.origin);
      if (!["https:", "http:"].includes(parsed.protocol) || !url.trim()) throw new Error();
      if (startSeconds === null || (end.trim() && (endSeconds === null || endSeconds <= startSeconds)))
        throw new Error();
    } catch {
      setError(
        showClipDetails
          ? "Enter an HTTP or HTTPS video URL and an end time after the start time."
          : "Upload a video or choose one from the media library."
      );
      return null;
    }
    const clip: CoachingCardDetailClip = {
      ...source,
      ...initialClip,
      key: initialClip?.key || requestId.current,
      associationId: initialClip?.associationId,
      slot: initialClip?.slot ?? sources.length,
      title: title.trim(),
      clipType: type,
      playlistName: initialClip?.playlistName || "",
      sourceName: sourceName.trim(),
      sourceUrl: parsed.href,
      thumbnail: source.thumbnail ?? null,
      sourceMedia: source.sourceMedia,
      streamId: source.streamId,
      eventId: source.eventId,
      startSegment: source.startSegment,
      endSegment: source.endSegment,
      playbackMode: source.playbackMode || "source",
      sourceStartSeconds:
        source.sourceStartSeconds ?? (source.playbackMode === "clip" ? source.startSeconds : undefined),
      startSeconds: startSeconds!,
      endSeconds,
      durationSeconds: endSeconds === null ? null : endSeconds - startSeconds!,
      addedAt: initialClip?.addedAt || new Date().toISOString(),
      note: note.trim(),
      period,
      gameClock: clock,
      tags: [
        ...new Set(
          tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean)
        ),
      ],
    };
    setError("");
    return clip;
  };
  const submit = async () => {
    if (busy || uploadPending || libraryVideo) return;
    const clip = readDraft();
    if (!clip) return;
    setSubmitting(true);
    try {
      await onAdd(clip, requestId.current);
      onClose();
    } catch {
      setError("Unable to save this clip. Your changes are still here. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <ModalCore
      isOpen
      handleClose={() => {
        if (!busy) onClose();
      }}
      width={EModalWidth.LG}
    >
      <form
        data-prevent-outside-click
        className="flex max-h-[90vh] flex-col p-5 text-custom-text-100"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Dialog.Title className="text-base font-semibold text-custom-text-100">
          {initialClip ? "Edit clip details" : "Add clip"}
        </Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-custom-text-300">
          {initialClip || capturedRange
            ? "Choose footage and a range to attach to this coaching card."
            : "Upload a new video or choose from the media library to add a separate clip."}
        </Dialog.Description>
        <div className="mt-4 min-h-0 overflow-y-auto">
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            <label className="block space-y-1 text-xs text-custom-text-200">
              <span>Clip type</span>
              <CustomSelect
                input
                closeOnSelect
                value={type}
                label={clipTypeConfig(type).label}
                onChange={setType}
                disabled={busy}
                optionsClassName="z-50"
              >
                {Object.entries(COACHING_CLIP_TYPES).map(([value, config]) => (
                  <CustomSelect.Option key={value} value={value}>
                    {config.label}
                  </CustomSelect.Option>
                ))}
              </CustomSelect>
            </label>
            {(initialClip || capturedRange) && sources.length > 0 && (
              <label className="block space-y-1 text-xs text-custom-text-200">
                <span>Video source</span>
                <CustomSelect
                  input
                  value={sourceKey}
                  label={sources.find((entry) => entry.key === sourceKey)?.sourceName || "Select existing video"}
                  disabled={busy || uploadPending}
                  optionsClassName="z-50"
                  onChange={(key: string) => {
                    setSourceKey(key);
                    const next = sources.find((entry) => entry.key === key);
                    if (next) selectSource(next);
                  }}
                >
                  {sources
                    .filter((clip) => clip.sourceUrl)
                    .map((clip) => (
                      <CustomSelect.Option key={clip.key} value={clip.key}>
                        {clip.sourceName || clip.title}
                      </CustomSelect.Option>
                    ))}
                </CustomSelect>
              </label>
            )}
            {workspaceSlug && projectId && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-custom-text-200">Video</p>
                {!showClipDetails && sourceName && (
                  <div className="flex items-center gap-2 rounded-md border border-custom-border-200 bg-custom-background-90 px-2.5 py-1.5">
                    <CheckCircle2 className="size-4 shrink-0 text-custom-primary-100" aria-hidden="true" />
                    <p role="status" className="min-w-0 flex-1 break-words text-xs text-custom-text-300">
                      Selected video <span className="font-medium text-custom-text-100">{sourceName}</span>
                    </p>
                    <Button
                      unstyled
                      type="button"
                      aria-label="Remove selected video"
                      title="Remove selected video"
                      disabled={uploadPending || Boolean(libraryVideo)}
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded text-custom-text-300 hover:bg-custom-background-80 hover:text-custom-text-100 focus-visible:outline focus-visible:outline-custom-primary-100 disabled:opacity-50"
                      onClick={() => {
                        setSourceKey("");
                        selectSource({});
                        libraryButton.current?.focus();
                      }}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
                <Button
                  ref={libraryButton}
                  variant="neutral-primary"
                  size="sm"
                  type="button"
                  disabled={uploadPending || Boolean(libraryVideo)}
                  aria-expanded={libraryOpen}
                  onClick={() => setLibraryOpen(!libraryOpen)}
                >
                  {libraryOpen ? "Hide media library" : "Choose from media library"}
                </Button>
                {libraryOpen && !uploadPending && (
                  <LibrarySourcePicker
                    workspaceSlug={workspaceSlug}
                    projectId={projectId}
                    onSelect={(item) => {
                      setLibraryOpen(false);
                      setLibraryVideo(item);
                    }}
                  />
                )}
                {libraryVideo && (
                  <LibraryVideoSelection
                    key={libraryVideo.id}
                    item={libraryVideo}
                    onSelect={(next) => {
                      setSourceKey("");
                      selectSource(next);
                    }}
                  />
                )}
              </div>
            )}
            {!initialClip && workspaceSlug && projectId && cardId && (
              <CoachingCardClipUpload
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                cardId={cardId}
                disabled={busy || Boolean(libraryVideo)}
                onPendingChange={setUploadPending}
                onSelect={(next) => {
                  setSourceKey("");
                  selectSource(next);
                }}
              />
            )}
            {showClipDetails && (
              <>
                <label className="block space-y-1 text-xs text-custom-text-200">
                  <span>Video URL</span>
                  <Input
                    className="w-full text-custom-text-100"
                    required
                    disabled={uploadPending}
                    value={url}
                    placeholder="https://…/playlist.m3u8"
                    onChange={(event) => {
                      setLibraryVideo(undefined);
                      setUrl(event.target.value);
                      setSource({ playbackMode: "source" });
                      setSourceKey("");
                      setStart("0");
                      setEnd("");
                      setPeriod("");
                      setClock("");
                    }}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs text-custom-text-200">
                    <span>Start (seconds or timecode)</span>
                    <Input
                      className="w-full text-custom-text-100"
                      value={start}
                      onChange={(event) => setStart(event.target.value)}
                      placeholder="00:18"
                    />
                    {getPosition && sourceKey === currentClip?.key && (
                      <Button
                        variant="link-primary"
                        size="sm"
                        type="button"
                        onClick={() => setStart(getPosition().toFixed(2))}
                      >
                        Set start from player
                      </Button>
                    )}
                  </label>
                  <label className="block space-y-1 text-xs text-custom-text-200">
                    <span>End (optional)</span>
                    <Input
                      className="w-full text-custom-text-100"
                      value={end}
                      onChange={(event) => setEnd(event.target.value)}
                      placeholder="00:31"
                    />
                    {getPosition && sourceKey === currentClip?.key && (
                      <Button
                        variant="link-primary"
                        size="sm"
                        type="button"
                        onClick={() => setEnd(getPosition().toFixed(2))}
                      >
                        Set end from player
                      </Button>
                    )}
                  </label>
                </div>
              </>
            )}
            <label className="block space-y-1 text-xs text-custom-text-200">
              <span>Clip title</span>
              <Input
                className="w-full text-custom-text-100"
                value={title}
                required
                maxLength={255}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setError("");
                }}
                placeholder="Practice rep — corrected footwork"
              />
            </label>
            {showClipDetails && (
              <>
                <label className="block space-y-1 text-xs text-custom-text-200">
                  <span>Source / event name</span>
                  <Input
                    className="w-full text-custom-text-100"
                    value={sourceName}
                    onChange={(event) => setSourceName(event.target.value)}
                    placeholder="Practice · Oct 8"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs text-custom-text-200">
                    <span>Period</span>
                    <Input
                      className="w-full text-custom-text-100"
                      value={period}
                      onChange={(event) => setPeriod(event.target.value)}
                      placeholder="Q2"
                    />
                  </label>
                  <label className="block space-y-1 text-xs text-custom-text-200">
                    <span>Game clock</span>
                    <Input
                      className="w-full text-custom-text-100"
                      value={clock}
                      onChange={(event) => setClock(event.target.value)}
                      placeholder="08:42"
                    />
                  </label>
                </div>
                <label className="block space-y-1 text-xs text-custom-text-200">
                  <span>Tags (comma separated)</span>
                  <Input
                    className="w-full text-custom-text-100"
                    value={tags}
                    onChange={(event) => setTags(event.target.value)}
                    placeholder="Footwork, First step"
                  />
                </label>
              </>
            )}
            <label className="block space-y-1 text-xs text-custom-text-200">
              <span>Coach note</span>
              <TextArea
                rows={4}
                className="min-h-28 resize-y text-sm text-custom-text-100"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Optional coaching note"
              />
            </label>
          </fieldset>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-xs text-custom-text-200">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-custom-border-200 pt-4">
          {!busy && !error && submitHint && (
            <p role="status" className="min-w-0 flex-1 basis-32 text-xs text-custom-text-300">
              {submitHint}
            </p>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button variant="neutral-primary" size="sm" type="button" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" disabled={busy || Boolean(submitHint)} loading={busy}>
              {initialClip ? "Save changes" : "Add clip"}
            </Button>
          </div>
        </div>
      </form>
    </ModalCore>
  );
};

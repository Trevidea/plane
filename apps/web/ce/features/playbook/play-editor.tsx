import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ListChecks, Save, UserRoundPlus } from "lucide-react";
import { Dialog } from "@headlessui/react";
import { DocumentEditorWithRef } from "@plane/editor";
import type { EditorRefApi, TFileHandler } from "@plane/editor";
import { Button, EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { buildArtifactFileUrl } from "@/plane-web/features/media-library/utils/media-artifact-url";
import type { ProgramAddress, SavedPlay } from "@/services/playbook.service";
import { diagramUrl, playbookError, playbookService } from "@/services/playbook.service";
import { TextField, buttonClass, primaryClass } from "./fields";
import { FilmGallery } from "./film-gallery";
import { PlayAssignment } from "./play-assignment";
import styles from "./play-document.module.css";
import { playAssignmentsPath } from "./routes";

type LeaveDestination = { kind: "link"; href: string } | { kind: "history"; key: string };

// The installed DOM typings do not yet include the full Navigation API.
type HistoryNavigation = EventTarget & {
  traverseTo: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> };
};
type HistoryNavigateEvent = Event & {
  navigationType: string;
  destination: { key: string; url: string; sameDocument: boolean };
};
const getHistoryNavigation = () => (window as Window & { navigation?: HistoryNavigation }).navigation;

const changesPage = (destination: URL) =>
  destination.pathname !== window.location.pathname || destination.search !== window.location.search;

function comparableHtml(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  // The image node calculates its aspect ratio on load; width is an editable setting.
  template.content.querySelectorAll("img, image-component").forEach((image) => {
    for (const name of image.getAttributeNames()) {
      if (name !== "src" && name !== "alt" && name !== "width") image.removeAttribute(name);
    }
  });
  return template.innerHTML;
}

export function PlayEditor({
  address,
  initial,
  href,
  startAssignment,
  focusName,
  clearAssignment,
}: {
  address: ProgramAddress;
  initial: SavedPlay;
  href: string;
  startAssignment: boolean;
  focusName: boolean;
  clearAssignment: () => void;
}) {
  const router = useRouter();
  const editor = useRef<EditorRefApi>(null);
  const documentContainer = useRef<HTMLDivElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const savedBody = useRef<string | null>(null);
  const savingRef = useRef(false);
  const warnBeforeLeaving = useRef(false);
  const [play, setPlay] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [dirtyBody, setDirtyBody] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [assigning, setAssigning] = useState(startAssignment);
  const [leaveDestination, setLeaveDestination] = useState<LeaveDestination | null>(null);
  const dirty = dirtyBody || name !== play.name;
  warnBeforeLeaving.current = dirty || saving;
  const imageUrl = diagramUrl(address, play.id, "plays");
  useEffect(() => {
    if (focusName && play.can_edit) nameInput.current?.focus();
  }, [focusName, play.can_edit]);
  const fileHandler = useMemo<TFileHandler>(() => {
    const diagram = new URL(imageUrl, typeof window === "undefined" ? "http://localhost" : window.location.origin);
    const getDiagramSource = (path: string) => {
      if (!path) return "";
      try {
        const resolved = new URL(path, diagram);
        if (resolved.origin !== diagram.origin || resolved.pathname !== diagram.pathname || resolved.hash) return "";
        if (resolved.search && !/^\?step=[\da-f-]{36}$/.test(resolved.search)) return "";
        return `${imageUrl}${resolved.search}`;
      } catch {
        return "";
      }
    };
    return {
      assetsUploadStatus: {},
      cancel: () => {},
      delete: async () => {},
      restore: async () => {},
      validation: { maxFileSize: 0 },
      checkIfAssetExists: async (path) => Boolean(getDiagramSource(path)),
      getAssetDownloadSrc: async (path) => getDiagramSource(path),
      getAssetSrc: async (path) => getDiagramSource(path),
      upload: async () => {
        throw new Error("Use the guided form to add the play diagram.");
      },
    };
  }, [imageUrl]);

  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!warnBeforeLeaving.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);

  useEffect(() => {
    const interceptLink = (event: MouseEvent) => {
      if (
        !warnBeforeLeaving.current ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const anchor = event.target.closest("a[href]");
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        (anchor.target && anchor.target !== "_self") ||
        anchor.hasAttribute("download") ||
        anchor.closest('[contenteditable="true"]')
      )
        return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      if (!changesPage(destination)) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaveDestination({ kind: "link", href: `${destination.pathname}${destination.search}${destination.hash}` });
    };
    const navigation = getHistoryNavigation();
    const interceptHistory = (event: Event) => {
      const { navigationType, destination } = event as HistoryNavigateEvent;
      // Full document unloads continue to use the browser's beforeunload confirmation.
      if (
        !warnBeforeLeaving.current ||
        event.defaultPrevented ||
        navigationType !== "traverse" ||
        !destination.sameDocument ||
        !event.cancelable ||
        !changesPage(new URL(destination.url))
      )
        return;
      event.preventDefault();
      setLeaveDestination((current) => current ?? { kind: "history", key: destination.key });
    };
    document.addEventListener("click", interceptLink, true);
    navigation?.addEventListener("navigate", interceptHistory);
    return () => {
      document.removeEventListener("click", interceptLink, true);
      navigation?.removeEventListener("navigate", interceptHistory);
    };
  }, []);

  const save = async (): Promise<boolean> => {
    if (savingRef.current) return false;
    if (!dirty) return true;
    const document = editor.current?.getDocument();
    if (!document || !name.trim()) {
      setError(!name.trim() ? "Enter a play name before saving." : "The play editor is not ready. Please try again.");
      return false;
    }
    savingRef.current = true;
    // Changing the editor's editable prop recreates its document, so lock the existing editor instead.
    editor.current?.blur();
    if (documentContainer.current) documentContainer.current.inert = true;
    setSaving(true);
    setError("");
    try {
      const result = await playbookService.savePlay(address, play.id, play.revision, name, document.html);
      editor.current?.setEditorValue(result.editor_html, false);
      const committed = editor.current?.getDocument();
      if (committed) savedBody.current = comparableHtml(committed.html);
      setPlay(result);
      setName(result.name);
      setDirtyBody(false);
      return true;
    } catch (reason) {
      setError(playbookError(reason));
      return false;
    } finally {
      if (documentContainer.current) documentContainer.current.inert = false;
      savingRef.current = false;
      setSaving(false);
    }
  };

  const leave = (destination: LeaveDestination) => {
    warnBeforeLeaving.current = false;
    setLeaveDestination(null);
    if (destination.kind === "link") {
      router.push(destination.href);
      return;
    }
    const navigation = getHistoryNavigation();
    if (navigation) {
      const { committed, finished } = navigation.traverseTo(destination.key);
      void Promise.all([committed, finished]).catch(() => {
        setError("Could not return to the previous page. Please try again.");
      });
    }
  };

  const discardAndLeave = () => {
    if (!leaveDestination || savingRef.current) return;
    editor.current?.setEditorValue(play.editor_html, false);
    const restored = editor.current?.getDocument();
    if (restored) savedBody.current = comparableHtml(restored.html);
    setName(play.name);
    setDirtyBody(false);
    setError("");
    leave(leaveDestination);
  };

  const saveAndLeave = async () => {
    if (!leaveDestination || savingRef.current) return;
    if (await save()) leave(leaveDestination);
  };

  return (
    <div className="h-full min-h-0 overflow-auto">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-custom-border-200 bg-custom-background-100 px-4 py-3 sm:px-6">
        <Link href={href} className={buttonClass}>
          <ArrowLeft size={16} />
          Pages
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={playAssignmentsPath(address, { play: play.id })} className={buttonClass}>
            <ListChecks size={15} /> View assignments
          </Link>
          <button type="button" className={buttonClass} disabled={dirty || saving} onClick={() => setAssigning(true)}>
            <UserRoundPlus size={15} /> Assign play
          </button>
          {play.can_edit && (
            <button
              type="button"
              className={primaryClass}
              disabled={saving || !dirty || !name.trim()}
              onClick={() => void save()}
            >
              <Save size={15} />
              {saving ? "Saving…" : "Save changes"}
            </button>
          )}
        </div>
      </header>
      <main className={`${styles.layout} mx-auto grid w-full grid-cols-1 gap-4 px-4 py-5 sm:px-6`}>
        <div className="grid gap-2">
          <h1 className="break-words text-xl font-semibold">{play.name}</h1>
          <div className="flex flex-wrap gap-2 text-xs text-custom-text-300">
            {[play.unit, play.category, ...play.labels].filter(Boolean).map((label, index) => (
              <span key={index} className="rounded bg-custom-background-90 px-2 py-1">
                {label}
              </span>
            ))}
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        {play.can_edit && (
          <fieldset disabled={saving}>
            <TextField label="Play name" value={name} maxLength={255} onChange={setName} inputRef={nameInput} />
          </fieldset>
        )}
        <div
          ref={documentContainer}
          aria-busy={saving}
          className={`${styles.document} border-t border-custom-border-200 pt-3`}
        >
          <DocumentEditorWithRef
            id={initial.id}
            ref={editor}
            editable={play.can_edit}
            value={play.editor_html}
            fileHandler={fileHandler}
            mentionHandler={{ renderComponent: () => null }}
            flaggedExtensions={[]}
            disabledExtensions={["issue-embed", "slash-commands", "ai"]}
            extendedEditorProps={undefined}
            handleEditorReady={(ready) => {
              const current = ready && editor.current?.getDocument();
              if (current) savedBody.current = comparableHtml(current.html);
            }}
            onChange={(_json, html) => {
              if (savedBody.current !== null) setDirtyBody(comparableHtml(html) !== savedBody.current);
            }}
            containerClassName="min-h-48"
          />
        </div>
        <FilmGallery
          clips={play.film_cards.map((clip) => {
            const id = `${clip.package_id}/${clip.artifact_id}`;
            if (!clip.available) return { id, title: clip.title };
            const context = { ...address, packageId: encodeURIComponent(clip.package_id) };
            return {
              id,
              title: clip.title,
              description: clip.description,
              duration: clip.duration,
              thumbnail: clip.thumbnail_id ? buildArtifactFileUrl(context, clip.thumbnail_id) : undefined,
              src: clip.playback_source || buildArtifactFileUrl(context, clip.artifact_id),
              hls: clip.format === "m3u8",
              libraryHref: `/${address.workspaceSlug}/projects/${address.projectId}/media-library/${encodeURIComponent(clip.artifact_id)}`,
            };
          })}
        />
      </main>
      <ModalCore
        isOpen={leaveDestination !== null}
        handleClose={() => {
          if (!savingRef.current) setLeaveDestination(null);
        }}
        position={EModalPosition.TOP}
        width={EModalWidth.LG}
        backdropClassName="bg-black/60 backdrop-blur-[2px]"
        className="border border-custom-border-400 bg-custom-background-100 shadow-2xl [[data-theme^=dark]_&]:bg-custom-background-80"
      >
        <div className="space-y-4 p-5">
          <Dialog.Title as="h2" className="text-lg font-semibold text-custom-text-100">
            {dirty || saving ? "Unsaved changes" : "Changes saved"}
          </Dialog.Title>
          <Dialog.Description className="text-sm leading-6 text-custom-text-100">
            {dirty || saving
              ? "You have unsaved changes to this play. Would you like to save them before leaving?"
              : "Your changes are saved. You can leave this play."}
          </Dialog.Description>
          {(error || !name.trim()) && (
            <p role="alert" className="text-sm text-red-700 [[data-theme^=dark]_&]:text-red-300">
              {!name.trim() ? "Enter a play name before saving." : error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="neutral-primary"
              size="md"
              className="min-h-9 border-custom-border-400 bg-custom-background-90 text-custom-text-100 hover:bg-custom-background-100 focus:bg-custom-background-100 focus:text-custom-text-100 focus-visible:ring-2 focus-visible:ring-custom-primary-100 max-sm:flex-1"
              disabled={saving}
              onClick={() => setLeaveDestination(null)}
            >
              Keep editing
            </Button>
            {(dirty || saving) && (
              <Button
                type="button"
                variant="outline-danger"
                size="md"
                className="min-h-9 text-red-700 hover:text-red-700 focus:text-red-700 focus-visible:ring-2 focus-visible:ring-red-500 max-sm:flex-1 [[data-theme^=dark]_&]:text-red-300 [[data-theme^=dark]_&]:hover:text-red-300 [[data-theme^=dark]_&]:focus:text-red-300"
                disabled={saving}
                onClick={discardAndLeave}
              >
                Discard changes
              </Button>
            )}
            <Button
              type="button"
              variant="primary"
              size="md"
              className="min-h-9 focus:text-white focus-visible:ring-2 focus-visible:ring-custom-primary-100 max-sm:w-full [[data-theme^=dark]_&]:bg-custom-primary-70 [[data-theme^=dark]_&]:hover:bg-custom-primary-80 [[data-theme^=dark]_&]:focus:bg-custom-primary-80"
              loading={saving}
              disabled={saving || !name.trim()}
              onClick={() => void saveAndLeave()}
            >
              {saving ? "Saving…" : dirty ? "Save and leave" : "Leave"}
            </Button>
          </div>
        </div>
      </ModalCore>
      {assigning && (
        <PlayAssignment
          address={address}
          play={play}
          onClose={() => {
            setAssigning(false);
            if (startAssignment) clearAssignment();
          }}
        />
      )}
    </div>
  );
}

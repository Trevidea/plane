import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ListChecks, Save, UserRoundPlus } from "lucide-react";
import { DocumentEditorWithRef } from "@plane/editor";
import type { EditorRefApi, TFileHandler } from "@plane/editor";
import { buildArtifactFileUrl } from "@/plane-web/features/media-library/utils/media-artifact-url";
import type { ProgramAddress, SavedPlay } from "@/services/playbook.service";
import { diagramUrl, playbookError, playbookService } from "@/services/playbook.service";
import { TextField, buttonClass, primaryClass } from "./fields";
import { FilmGallery } from "./film-gallery";
import { PlayAssignment } from "./play-assignment";
import styles from "./play-document.module.css";
import { playAssignmentsPath } from "./routes";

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
  const editor = useRef<EditorRefApi>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const savedBody = useRef<string | null>(null);
  const [play, setPlay] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [dirtyBody, setDirtyBody] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [assigning, setAssigning] = useState(startAssignment);
  const dirty = dirtyBody || name !== play.name;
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
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);

  const save = async () => {
    const document = editor.current?.getDocument();
    if (!document || saving) return;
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
    } catch (reason) {
      setError(playbookError(reason));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="h-full min-h-0 overflow-auto">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-custom-border-200 bg-custom-background-100 px-4 py-3 sm:px-6">
        <a
          href={href}
          className={buttonClass}
          onClick={(event) => {
            if ((dirty || saving) && !window.confirm("Leave without saving these changes?")) event.preventDefault();
          }}
        >
          <ArrowLeft size={16} />
          Pages
        </a>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={playAssignmentsPath(address, { play: play.id })}
            className={buttonClass}
            onClick={(event) => {
              if ((dirty || saving) && !window.confirm("Leave without saving these changes?")) event.preventDefault();
            }}
          >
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
        <div className={`${styles.document} border-t border-custom-border-200 pt-3`}>
          <DocumentEditorWithRef
            id={initial.id}
            ref={editor}
            editable={play.can_edit && !saving}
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

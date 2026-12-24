import { useEffect, useId, useRef, useState } from "react";
import useSWR from "swr";
import { Camera, Crop, ImagePlus, Plus, Search, Upload, X } from "lucide-react";
import { MediaLibraryService } from "@/services/media-library.service";
import type { PlayFilm, ProgramAddress } from "@/services/playbook.service";
import { RemoveButton, buttonClass, inputClass, primaryClass } from "./fields";

const mediaLibrary = new MediaLibraryService();
const filmFormats = ["mp4", "m3u8", "mov", "webm", "m4v"];
const imageTypes = "image/jpeg,image/png,image/webp";
const zeroCrop = { left: 0, right: 0, top: 0, bottom: 0 };

export function DiagramField({
  savedUrl,
  onUpload,
  onRemove,
  compact = false,
  main = false,
}: {
  savedUrl?: string;
  onUpload: (image: Blob) => Promise<void>;
  onRemove: () => Promise<void>;
  compact?: boolean;
  main?: boolean;
}) {
  const fileId = useId();
  const photoId = useId();
  const fileRef = useRef<HTMLImageElement>(null);
  const [preview, setPreview] = useState("");
  const [crop, setCrop] = useState(zeroCrop);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview]
  );

  const choose = (file?: File) => {
    if (!file) return;
    if (!imageTypes.split(",").includes(file.type) || file.size > 6 * 1024 * 1024) {
      setError("Choose a JPEG, PNG, or WebP image under 6 MB.");
      return;
    }
    setError("");
    setCrop(zeroCrop);
    setPreview(URL.createObjectURL(file));
  };

  const upload = async () => {
    const source = fileRef.current;
    if (!source?.naturalWidth || !source.naturalHeight) return;
    const sx = (source.naturalWidth * crop.left) / 100;
    const sy = (source.naturalHeight * crop.top) / 100;
    const width = (source.naturalWidth * (100 - crop.left - crop.right)) / 100;
    const height = (source.naturalHeight * (100 - crop.top - crop.bottom)) / 100;
    const scale = Math.min(2000 / Math.max(width, height), 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError("The diagram could not be prepared.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, sx, sy, width, height, 0, 0, canvas.width, canvas.height);
      const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.92));
      if (!image) throw new Error("The diagram could not be prepared.");
      await onUpload(image);
      setPreview("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The diagram could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3">
      {preview ? (
        <>
          <div className="relative w-fit max-w-full overflow-hidden rounded border border-custom-border-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview}
              ref={fileRef}
              alt="Diagram to crop"
              className="max-h-80 w-auto max-w-full object-contain"
              onError={() => setError("The image could not be opened.")}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_40rem_rgba(0,0,0,0.45)]"
              style={{ left: `${crop.left}%`, right: `${crop.right}%`, top: `${crop.top}%`, bottom: `${crop.bottom}%` }}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2" aria-label="Crop edges">
            {(["left", "right", "top", "bottom"] as const).map((edge) => (
              <label key={edge} className="grid gap-1 text-sm capitalize">
                Crop {edge} ({crop[edge]}%)
                <input
                  type="range"
                  min={0}
                  max={45}
                  value={crop[edge]}
                  disabled={busy}
                  onChange={(e) => setCrop({ ...crop, [edge]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryClass} disabled={busy} onClick={() => void upload()}>
              <Crop size={15} />
              {busy ? "Saving diagram…" : "Use diagram"}
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => {
                setPreview("");
                setError("");
              }}
            >
              <X size={15} />
              Cancel
            </button>
          </div>
        </>
      ) : (
        <div
          role="group"
          aria-label="Diagram upload"
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            const disabled = Boolean(event.currentTarget.closest("fieldset:disabled"));
            event.dataTransfer.dropEffect = disabled ? "none" : "copy";
            if (!disabled) setDragging(true);
          }}
          onDragLeave={(event) => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
              setDragging(false);
            }
          }}
          onDrop={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            setDragging(false);
            if (!event.currentTarget.closest("fieldset:disabled")) choose(event.dataTransfer.files[0]);
          }}
          className={`grid min-w-0 gap-4 rounded-md ${dragging ? "bg-custom-primary-100/10" : "bg-custom-background-90"} ${compact ? "p-3" : "p-4"}`}
        >
          {savedUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={savedUrl}
              className={`w-full rounded bg-custom-background-100 object-contain ${compact ? "max-h-48" : "max-h-96"}`}
              alt="Saved play diagram"
            />
          )}
          {!savedUrl && (
            <div className={`mx-auto grid place-items-center gap-2 text-center ${compact ? "pt-1" : "pt-5"}`}>
              <span className="grid size-10 place-items-center rounded-md bg-custom-background-100 text-custom-primary-100">
                <Upload size={19} aria-hidden="true" />
              </span>
              <p className="text-sm font-semibold">{dragging ? "Drop image here" : "Upload a diagram"}</p>
              <p className="text-xs text-custom-text-300">JPEG, PNG or WebP · Up to 6 MB</p>
            </div>
          )}
          <div className={`flex flex-wrap gap-2 ${savedUrl ? "" : "justify-center pb-2"}`}>
            <label
              htmlFor={fileId}
              className={`${savedUrl ? buttonClass : primaryClass} cursor-pointer focus-within:ring-2 focus-within:ring-custom-primary-100`}
            >
              <ImagePlus size={15} />
              {savedUrl ? "Replace diagram" : "Choose image"}
              <input
                id={fileId}
                type="file"
                data-playbook-field={main ? "diagram" : undefined}
                accept={imageTypes}
                className="sr-only"
                onChange={(e) => {
                  choose(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <label
              htmlFor={photoId}
              className={`${buttonClass} cursor-pointer focus-within:ring-2 focus-within:ring-custom-primary-100`}
            >
              <Camera size={15} />
              Take photo
              <input
                id={photoId}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  choose(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            {savedUrl && (
              <RemoveButton
                label="Remove saved diagram"
                onClick={() =>
                  void onRemove().catch((reason) => {
                    setError(reason instanceof Error ? reason.message : "The diagram could not be removed.");
                  })
                }
              />
            )}
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

export function FilmField({
  address,
  selected,
  onChange,
  competition = false,
}: {
  address: ProgramAddress;
  selected: PlayFilm[];
  onChange: (clips: PlayFilm[]) => void;
  competition?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [cursor, setCursor] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const manifest = useSWR(["playbook-media", address.workspaceSlug, address.projectId], () =>
    mediaLibrary.ensureProjectLibrary(address.workspaceSlug, address.projectId, undefined, true)
  );
  const packageId = manifest.data?.id;
  const artifacts = useSWR(
    packageId
      ? ["playbook-clips", address.workspaceSlug, address.projectId, packageId, search, cursor, competition]
      : null,
    () => {
      const params = new URLSearchParams({ q: search, per_page: "20" });
      (competition ? ["mp4"] : filmFormats).forEach((format) => params.append("formats", format));
      if (cursor) params.set("cursor", cursor);
      return mediaLibrary.getArtifacts(address.workspaceSlug, address.projectId, packageId!, params);
    }
  );
  const results = Array.isArray(artifacts.data) ? artifacts.data : artifacts.data?.results || [];
  const next =
    !Array.isArray(artifacts.data) && artifacts.data?.next_page_results ? artifacts.data.next_cursor : undefined;
  const previous =
    !Array.isArray(artifacts.data) && artifacts.data?.prev_page_results ? artifacts.data.prev_cursor : undefined;
  const match = (clip: PlayFilm, id: string) => clip.package_id === packageId && clip.artifact_id === id;
  const failed = manifest.error || artifacts.error;

  return (
    <div className="grid gap-4">
      {selected.length > 0 && (
        <ul aria-label="Selected clips" className="divide-y divide-custom-border-200 border-y border-custom-border-200">
          {selected.map((clip, index) => (
            <li
              key={`${clip.package_id}/${clip.artifact_id}`}
              className="flex items-center justify-between gap-2 py-1.5 text-sm"
            >
              <span className="min-w-0 break-words">
                {results.find((item) => match(clip, item.name))?.title || clip.artifact_id}
              </span>
              <RemoveButton
                label={`Remove clip ${index + 1}`}
                onClick={() => onChange(selected.filter((_, i) => index !== i))}
              />
            </li>
          ))}
        </ul>
      )}
      <label className="flex items-center gap-2">
        <Search size={16} aria-hidden="true" />
        <input
          className={inputClass}
          aria-label="Search Media Library clips"
          placeholder="Search clips"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor("");
          }}
        />
      </label>
      {failed ? (
        <div role="alert" className="flex items-center justify-between gap-2 text-sm">
          Could not load Media Library clips.
          <button
            type="button"
            className={buttonClass}
            onClick={() => void (manifest.error ? manifest.mutate() : artifacts.mutate())}
          >
            Retry
          </button>
        </div>
      ) : manifest.isLoading || artifacts.isLoading ? (
        <p role="status" className="text-sm">
          Loading clips…
        </p>
      ) : results.length === 0 ? (
        <p className="text-sm text-custom-text-300">No matching clips.</p>
      ) : (
        <ul className="divide-y divide-custom-border-200 border-y border-custom-border-200">
          {results.map((item) => {
            const added = selected.some((clip) => match(clip, item.name));
            return (
              <li key={item.name} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 break-words">{item.title || item.name}</span>
                <button
                  type="button"
                  disabled={added || (!competition && selected.length >= 8)}
                  className={buttonClass}
                  onClick={() =>
                    packageId &&
                    onChange([...(competition ? [] : selected), { package_id: packageId, artifact_id: item.name }])
                  }
                >
                  {!added && <Plus size={14} />}
                  {added ? (competition ? "Selected" : "Added") : competition ? "Select" : "Add"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {(previous || next) && (
        <div className="flex gap-2">
          <button
            type="button"
            className={buttonClass}
            disabled={!previous}
            onClick={() => previous && setCursor(previous)}
          >
            Previous clips
          </button>
          <button type="button" className={buttonClass} disabled={!next} onClick={() => next && setCursor(next)}>
            Next clips
          </button>
        </div>
      )}
    </div>
  );
}

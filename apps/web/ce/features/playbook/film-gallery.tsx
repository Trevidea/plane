import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Film, Play, X } from "lucide-react";
import { Dialog } from "@headlessui/react";
import { EModalWidth, ModalCore } from "@plane/ui";
import { beginCurrentWorkflow, observeVideoReadiness } from "@/helpers/workflow-diagnostics";
import { HlsVideo } from "@/plane-web/features/media-library/components/hls-video";
import { formatMediaDurationLabel } from "@/plane-web/features/media-library/utils/media-duration";
import { buttonClass } from "./fields";

export type FilmCard = {
  id: string;
  title: string;
  description?: string;
  thumbnail?: string;
  duration?: number | string | null;
  src?: string;
  hls?: boolean;
  libraryHref?: string;
};

function FilmPlayer({ clip, onClose }: { clip: FilmCard; onClose: () => void }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onError = useCallback(() => setFailed(true), []);
  const playerClass = "mx-auto aspect-video w-full max-h-[65dvh] rounded bg-black";
  useEffect(() => {
    if (failed || clip.hls || !videoRef.current) return;
    const diagnostic = observeVideoReadiness(videoRef.current, true, () =>
      beginCurrentWorkflow("playback", "playbook-film-playback")
    );
    return diagnostic.dispose;
  }, [attempt, clip.hls, clip.src, failed]);

  return (
    <ModalCore isOpen handleClose={onClose} width={EModalWidth.XXXXL}>
      <div className="grid min-w-0 gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <Dialog.Title as="h2" className="min-w-0 break-words text-base font-semibold">
            {clip.title}
          </Dialog.Title>
          <button
            type="button"
            aria-label="Close film player"
            title="Close"
            className="grid size-8 shrink-0 place-items-center rounded hover:bg-custom-background-90"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {failed || !clip.src ? (
          <div className="grid justify-items-center gap-3 rounded bg-custom-background-90 p-6 text-center text-sm">
            <p role="alert">This clip couldn’t be played.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setAttempt((value) => value + 1);
                  setFailed(false);
                }}
              >
                Retry
              </button>
              {clip.libraryHref && (
                <Link className={buttonClass} href={clip.libraryHref}>
                  Open in Media Library <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              )}
            </div>
          </div>
        ) : clip.hls ? (
          <HlsVideo
            key={attempt}
            src={clip.src}
            poster={clip.thumbnail}
            className={playerClass}
            autoPlay
            onError={onError}
            diagnosticStep="playbook-film-playback"
          />
        ) : (
          // Media Library does not currently provide caption tracks for imported recordings.
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            key={attempt}
            ref={videoRef}
            aria-label={clip.title}
            src={clip.src}
            poster={clip.thumbnail}
            className={playerClass}
            controls
            autoPlay
            playsInline
            onError={onError}
          />
        )}
        {clip.description && <p className="break-words text-sm text-custom-text-200">{clip.description}</p>}
      </div>
    </ModalCore>
  );
}

function Preview({ clip }: { clip: FilmCard }) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const duration = formatMediaDurationLabel(clip.duration).replace(/^00:0?/, "");

  return (
    <div className="relative grid aspect-video place-items-center overflow-hidden bg-custom-background-90">
      {clip.thumbnail && !thumbnailFailed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={clip.thumbnail}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
          onError={() => setThumbnailFailed(true)}
        />
      )}
      <span className="absolute left-2 top-2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
        KANAVIO CLIP
      </span>
      <span className="relative grid size-11 place-items-center rounded-full bg-white text-neutral-900 shadow group-enabled:group-hover:bg-neutral-200">
        {clip.src ? <Play size={18} fill="currentColor" aria-hidden="true" /> : <Film size={18} aria-hidden="true" />}
      </span>
      {duration && (
        <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-xs tabular-nums text-white">
          {duration}
        </span>
      )}
    </div>
  );
}

export function FilmGallery({ clips }: { clips: FilmCard[] }) {
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [active, setActive] = useState<string>();
  const clip = clips.find((item) => item.id === active && item.src);
  if (!clips.length) return null;

  return (
    <section aria-label="Film clips" className="grid min-w-0 gap-3">
      <h2 className="text-xl font-semibold">Film</h2>
      <ul className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2">
        {clips.map((item) => (
          <li key={item.id} className="min-w-0">
            <button
              type="button"
              aria-label={item.src ? `Play ${item.title}` : `${item.title} unavailable`}
              disabled={!item.src}
              onClick={(event) => {
                trigger.current = event.currentTarget;
                setActive(item.id);
              }}
              className="group flex h-full w-full flex-col overflow-hidden rounded-lg bg-custom-background-100 text-left ring-1 ring-inset ring-custom-border-200 enabled:hover:ring-custom-border-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-custom-primary-100"
            >
              <div className="w-full">
                <Preview key={item.thumbnail} clip={item} />
              </div>
              <div className="grid gap-0.5 p-3 [overflow-wrap:anywhere]">
                <span className="text-sm font-semibold">{item.title}</span>
                {(item.description || !item.src) && (
                  <span className="text-xs text-custom-text-200">
                    {item.src ? item.description : "Clip unavailable"}
                  </span>
                )}
              </div>
            </button>
          </li>
        ))}
      </ul>
      {clip && (
        <FilmPlayer
          key={clip.id}
          clip={clip}
          onClose={() => {
            setActive(undefined);
            requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
          }}
        />
      )}
    </section>
  );
}

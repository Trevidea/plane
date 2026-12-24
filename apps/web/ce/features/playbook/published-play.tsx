import { useMemo } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen } from "lucide-react";
import { API_BASE_URL } from "@plane/constants";
import { DocumentEditorWithRef } from "@plane/editor";
import type { TFileHandler } from "@plane/editor";
import { Loader } from "@plane/ui";
import type { ProgramAddress, PublishedPlay } from "@/services/playbook.service";
import { playbookCopyPath } from "@/services/playbook.service";
import { buttonClass } from "./fields";

const contentClass = "mx-auto grid w-full max-w-4xl grid-cols-1 gap-4 px-4 py-6 sm:px-6";

export function PublishedPlayLayout({ back, children }: { back: string; children: ReactNode }) {
  return (
    <div className="h-full min-h-0 overflow-auto">
      <header className="sticky top-0 z-10 border-b border-custom-border-200 bg-custom-background-100 px-4 py-3 sm:px-6">
        <Link className={buttonClass} href={back}>
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Play assignments
        </Link>
      </header>
      <main>{children}</main>
    </div>
  );
}

export function PublishedPlaySkeleton() {
  return (
    <>
      <p role="status" className="sr-only">
        Loading published play
      </p>
      <div aria-hidden="true" className={`${contentClass} motion-safe:animate-pulse`}>
        <div className="grid gap-2 border-b border-custom-border-200 pb-3">
          <Loader.Item width="10rem" height="1.25rem" />
          <Loader.Item width="min(18rem, 75%)" height="1.75rem" />
          <Loader.Item width="9rem" height="1.25rem" />
        </div>
        <div className="grid gap-4 pb-6">
          <Loader.Item width="7rem" height="1.5rem" />
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="grid grid-cols-2 gap-4">
              <Loader.Item width="45%" height="1rem" />
              <Loader.Item width="85%" height="1rem" />
            </div>
          ))}
        </div>
        <div className="grid gap-4">
          <Loader.Item width="7rem" height="1.5rem" />
          <div className="aspect-[4/3] w-full max-w-xs">
            <Loader.Item width="100%" height="100%" />
          </div>
          <Loader.Item width="70%" height="1rem" />
        </div>
      </div>
    </>
  );
}

export function PublishedPlayView({
  address,
  issueId,
  copy,
}: {
  address: ProgramAddress;
  issueId: string;
  copy: PublishedPlay;
}) {
  const prefix = `${playbookCopyPath(address, issueId)}images/`;
  const files = useMemo<TFileHandler>(() => {
    const source = (path: string) =>
      path.startsWith(prefix) && /^[1-9]\d*\/$/.test(path.slice(prefix.length))
        ? `${API_BASE_URL.replace(/\/$/, "")}${path}`
        : "";
    return {
      assetsUploadStatus: {},
      cancel: () => {},
      delete: async () => {},
      restore: async () => {},
      validation: { maxFileSize: 0 },
      checkIfAssetExists: async (path) => Boolean(source(path)),
      getAssetDownloadSrc: async (path) => source(path),
      getAssetSrc: async (path) => source(path),
      upload: async () => {
        throw new Error("Published plays are read-only.");
      },
    };
  }, [prefix]);
  return (
    <article className={contentClass}>
      <header className="space-y-2 border-b border-custom-border-200 pb-3">
        <p className="flex items-center gap-2 text-sm text-custom-text-300">
          <BookOpen size={16} /> Published play · Revision {copy.revision}
        </p>
        <h1 className="break-words text-xl font-semibold">{copy.name}</h1>
        <p className="break-words text-sm text-custom-text-300">
          {[copy.unit, copy.category, ...copy.labels].filter(Boolean).join(" · ")}
        </p>
      </header>
      <DocumentEditorWithRef
        id={copy.id}
        editable={false}
        value={copy.rendered_html}
        fileHandler={files}
        mentionHandler={{ renderComponent: () => null }}
        flaggedExtensions={[]}
        disabledExtensions={["issue-embed", "slash-commands", "ai"]}
        extendedEditorProps={undefined}
        containerClassName="min-h-48 min-w-0 [&_.table-wrapper]:max-w-full [&_.table-wrapper_col]:!w-auto [&_.table-wrapper_table]:!w-full [&_.table-wrapper_table]:!min-w-0 [&_.table-wrapper_td]:[overflow-wrap:anywhere] [&_.table-wrapper_th]:[overflow-wrap:anywhere]"
      />
      {Boolean(copy.film?.length) && (
        <section aria-label="Film clips" className="grid gap-3 border-t border-custom-border-200 pt-4">
          <h2 className="text-base font-semibold">Film</h2>
          {copy.film?.map((clip) => (
            <figure key={clip.index} className="grid min-w-0 gap-2">
              <figcaption className="break-words text-sm font-medium">{clip.title}</figcaption>
              {clip.playback_url === `${playbookCopyPath(address, issueId)}film/${clip.index}/` ? (
                // Media Library does not currently provide caption tracks for imported recordings.
                // eslint-disable-next-line jsx-a11y/media-has-caption
                <video
                  controls
                  preload="none"
                  aria-label={clip.title}
                  className="aspect-video w-full max-w-xl rounded bg-black"
                  src={`${API_BASE_URL.replace(/\/$/, "")}${clip.playback_url}`}
                />
              ) : (
                <p className="text-sm text-custom-text-300">This clip is no longer available.</p>
              )}
            </figure>
          ))}
        </section>
      )}
    </article>
  );
}

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import draftStyles from "./draft-controls.module.css";
import { buttonClass } from "./fields";
import playStyles from "./play-document.module.css";

// Keep the route fallback renderable without the client UI bundle.
function SkeletonBlock({ width, height, className = "" }: { width: string; height: string; className?: string }) {
  return <div className={`rounded-md bg-custom-background-80 ${className}`} style={{ width, height }} />;
}

function DraftFormSkeleton() {
  return (
    <div className="grid px-4 @[46rem]/play-draft:grid-cols-[12rem_minmax(0,68rem)] @[46rem]/play-draft:px-6">
      <div className="border-b border-custom-border-200 py-3 @[46rem]/play-draft:hidden">
        <SkeletonBlock width="100%" height="2.25rem" />
      </div>
      <div className="hidden space-y-4 py-6 pr-4 @[46rem]/play-draft:block">
        <SkeletonBlock width="72%" height="1.5rem" />
        {Array.from({ length: 7 }, (_, index) => (
          <SkeletonBlock key={index} width="90%" height="1.5rem" />
        ))}
      </div>
      <div className="min-w-0 pb-7 pt-5 @[46rem]/play-draft:border-l @[46rem]/play-draft:border-custom-border-200 @[46rem]/play-draft:px-6 @[46rem]/play-draft:pt-6">
        <div className="mb-5 flex items-center gap-3 border-b border-custom-border-200 pb-4">
          <SkeletonBlock width="2.5rem" height="2.5rem" className="shrink-0" />
          <SkeletonBlock width="6rem" height="1.25rem" />
        </div>
        <div className="grid gap-4 @[34rem]/play-draft:grid-cols-2">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className={`grid gap-1.5 ${index === 0 || index === 5 ? "col-span-full" : ""}`}>
              <SkeletonBlock width="5rem" height="1rem" />
              <SkeletonBlock width="100%" height={index === 5 ? "3.5rem" : "2.25rem"} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SavedPlaySkeleton() {
  return (
    <div className={`${playStyles.layout} mx-auto grid w-full gap-4 px-4 py-5 sm:px-6`}>
      <div className="grid gap-2">
        <SkeletonBlock width="min(16rem, 75%)" height="1.75rem" />
        <SkeletonBlock width="9rem" height="1.25rem" />
      </div>
      <div className="grid gap-1.5">
        <SkeletonBlock width="5rem" height="1rem" />
        <SkeletonBlock width="100%" height="2.25rem" />
      </div>
      <div className="grid gap-4 border-t border-custom-border-200 pt-4">
        <SkeletonBlock width="9rem" height="1.5rem" />
        <SkeletonBlock width="90%" height="1rem" />
        <SkeletonBlock width="68%" height="1rem" />
        <div className="aspect-[4/3] w-full max-w-md">
          <SkeletonBlock width="100%" height="100%" />
        </div>
      </div>
    </div>
  );
}

export function PlayEditorPending({
  back,
  draft = false,
  loadingLabel = draft ? "Loading play draft" : "Loading saved play",
  children,
}: {
  back: string;
  draft?: boolean;
  loadingLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`h-full min-h-0 min-w-0 overflow-auto ${draft ? `${draftStyles.form} @container/play-draft bg-custom-background-100` : ""}`}
    >
      <header
        className={`sticky top-0 z-10 flex items-center gap-3 border-b border-custom-border-200 bg-custom-background-100 px-4 ${draft ? "min-h-16 py-2 @[46rem]/play-draft:px-6" : "py-3 sm:px-6"}`}
      >
        <Link
          href={back}
          className={draft ? `${buttonClass} size-9 shrink-0 px-0` : buttonClass}
          aria-label="Back to Pages"
          title="Back to Pages"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {!draft && "Pages"}
        </Link>
        {draft && (
          <div>
            <p className="text-base font-semibold leading-tight">New play</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-custom-text-200">
              <Lock size={11} aria-hidden="true" /> Private draft
            </p>
          </div>
        )}
      </header>
      <main>
        {children ?? (
          <>
            <p role="status" className="sr-only">
              {loadingLabel}
            </p>
            <div aria-hidden="true" className="motion-safe:animate-pulse">
              {draft ? <DraftFormSkeleton /> : <SavedPlaySkeleton />}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

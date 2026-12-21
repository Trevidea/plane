"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { BookOpen, ChevronLeft, ChevronRight, FileText, Plus, Search } from "lucide-react";
import type { PlaybookConfig, PlaySummary, ProgramAddress } from "@/services/playbook.service";
import { playbookConfigKey, playbookError, playbookService, playbookStatus } from "@/services/playbook.service";
import { DraftForm } from "./draft-form";
import { inputClass, buttonClass, primaryClass } from "./fields";
import { PlayEditor } from "./play-editor";
import { PublishedPlayView } from "./published-play";

const configOptions = { shouldRetryOnError: false };

function PageStatus({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm">
      <span role={retry ? "alert" : "status"}>{text}</span>
      {retry && (
        <button className={buttonClass} type="button" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  );
}

function PageLinks({
  selected,
  previous,
  next,
  setPage,
}: {
  selected: number;
  previous?: string | null;
  next?: string | null;
  setPage: (value: number) => void;
}) {
  if (!previous && !next && selected === 1) return null;
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={buttonClass}
        aria-label="Previous page"
        title="Previous page"
        disabled={selected <= 1}
        onClick={() => setPage(selected - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <span className="text-sm text-custom-text-300">Page {selected}</span>
      <button
        type="button"
        className={buttonClass}
        aria-label="Next page"
        title="Next page"
        disabled={!next}
        onClick={() => setPage(selected + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

function Library({ address, base, config }: { address: ProgramAddress; base: string; config: PlaybookConfig }) {
  const router = useRouter();
  const [tab, setTab] = useState<"plays" | "drafts">("plays");
  const [playPage, setPlayPage] = useState(1);
  const [draftPage, setDraftPage] = useState(1);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { workspaceSlug, projectId } = address;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(input.trim());
      setPlayPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [input]);
  const plays = useSWR(
    tab === "plays" ? ["playbook-plays", workspaceSlug, projectId, playPage, search] : null,
    () => playbookService.plays(address, playPage, search),
    { revalidateOnMount: true }
  );
  const drafts = useSWR(
    tab === "drafts" ? ["playbook-drafts", workspaceSlug, projectId, draftPage] : null,
    () => playbookService.drafts(address, draftPage),
    { revalidateOnMount: true }
  );
  const groups = new Map<string, PlaySummary[]>();
  for (const play of plays.data?.results || []) {
    const group = groups.get(play.unit) || [];
    group.push(play);
    groups.set(play.unit, group);
  }

  function createDraft() {
    setBusy(true);
    setError("");
    void playbookService
      .createDraft(address)
      .then((draft) => {
        router.push(`${base}?draft=${draft.id}`);
      })
      .catch((reason) => {
        setError(playbookError(reason));
        setBusy(false);
      });
  }

  return (
    <div className="h-full min-h-0 overflow-auto">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-custom-border-200 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <BookOpen size={19} />
          <h1 className="text-lg font-semibold">Playbook</h1>
          {config.sport && <span className="text-xs text-custom-text-300">{config.sport}</span>}
        </div>
        <button type="button" className={primaryClass} onClick={createDraft} disabled={busy}>
          <Plus size={16} />
          {busy ? "Opening…" : "New play"}
        </button>
      </header>
      <main className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-4 sm:px-6">
        {error && (
          <p className="text-sm text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-custom-border-200 pb-3">
          <div className="flex gap-1" aria-label="Playbook views">
            {(["plays", "drafts"] as const).map((view) => (
              <button
                key={view}
                type="button"
                aria-pressed={tab === view}
                className={`${buttonClass} ${tab === view ? "bg-custom-background-90 text-custom-primary-100" : "border-transparent"}`}
                onClick={() => setTab(view)}
              >
                {view === "plays" ? "Saved plays" : "My drafts"}
              </button>
            ))}
          </div>
          {tab === "plays" && (
            <label className="flex items-center gap-2">
              <Search size={16} aria-hidden="true" />
              <input
                className={inputClass}
                aria-label="Search saved plays"
                placeholder="Search plays"
                value={input}
                onChange={(event) => setInput(event.target.value)}
              />
            </label>
          )}
        </div>
        {tab === "plays" ? (
          plays.error ? (
            <PageStatus text={playbookError(plays.error)} retry={() => void plays.mutate()} />
          ) : plays.isLoading ? (
            <PageStatus text="Loading plays…" />
          ) : groups.size === 0 ? (
            <p className="text-sm text-custom-text-300">{search ? "No matching plays." : "No saved plays."}</p>
          ) : (
            <div className="grid gap-4">
              {[...groups].map(([unit, entries]) => (
                <section key={unit}>
                  <h2 className="mb-2 break-words text-sm font-semibold">{unit}</h2>
                  <ul className="divide-y divide-custom-border-200 border-y border-custom-border-200">
                    {entries.map((play) => (
                      <li key={play.id}>
                        <Link
                          href={`${base}?play=${play.id}`}
                          className="flex min-w-0 items-center gap-2 px-2 py-2 hover:bg-custom-background-90"
                        >
                          <FileText size={16} className="shrink-0" />
                          <span className="min-w-0 flex-1 break-words text-sm font-medium">{play.name}</span>
                          {play.category && (
                            <span className="max-w-[45%] shrink-0 break-words text-right text-xs text-custom-text-300">
                              {play.category}
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        ) : drafts.error ? (
          <PageStatus text={playbookError(drafts.error)} retry={() => void drafts.mutate()} />
        ) : drafts.isLoading ? (
          <PageStatus text="Loading drafts…" />
        ) : !drafts.data?.results.length ? (
          <p className="text-sm text-custom-text-300">No drafts.</p>
        ) : (
          <ul className="divide-y divide-custom-border-200 border-y border-custom-border-200">
            {drafts.data.results.map((draft) => (
              <li key={draft.id}>
                <Link
                  href={`${base}?draft=${draft.id}`}
                  className="flex min-w-0 items-center gap-2 px-2 py-2 hover:bg-custom-background-90"
                >
                  <FileText size={16} className="shrink-0" />
                  <span className="min-w-0 flex-1 break-words text-sm font-medium">
                    {draft.name || "Untitled play"}
                  </span>
                  <span className="shrink-0 text-xs text-custom-text-300">Resume</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {tab === "plays" ? (
          <PageLinks
            selected={playPage}
            previous={plays.data?.previous}
            next={plays.data?.next}
            setPage={setPlayPage}
          />
        ) : (
          <PageLinks
            selected={draftPage}
            previous={drafts.data?.previous}
            next={drafts.data?.next}
            setPage={setDraftPage}
          />
        )}
      </main>
    </div>
  );
}

const uuid = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function PlaybookRoot({ workspaceSlug, projectId }: ProgramAddress) {
  const address = { workspaceSlug, projectId };
  const router = useRouter();
  const [assignmentPlay, setAssignmentPlay] = useState<string | null>(null);
  const params = useSearchParams();
  const draft = params.get("draft");
  const play = params.get("play");
  const copy = params.get("copy");
  const base = `/${workspaceSlug}/projects/${projectId}/playbook`;
  const config = useSWR(playbookConfigKey(address), () => playbookService.config(address), configOptions);
  const draftQuery = useSWR(
    config.data && draft && uuid.test(draft) ? ["playbook-draft", workspaceSlug, projectId, draft] : null,
    () => playbookService.draft(address, draft!),
    { shouldRetryOnError: false, revalidateOnFocus: false }
  );
  const playQuery = useSWR(
    config.data && play && uuid.test(play) ? ["playbook-play", workspaceSlug, projectId, play] : null,
    () => playbookService.play(address, play!),
    { shouldRetryOnError: false, revalidateOnFocus: false }
  );
  const copyQuery = useSWR(
    config.data && copy && uuid.test(copy) ? ["playbook-copy", workspaceSlug, projectId, copy] : null,
    () => playbookService.copy(address, copy!),
    configOptions
  );

  if (config.error)
    return (
      <PageStatus
        text={playbookError(config.error)}
        retry={playbookStatus(config.error) === 403 ? undefined : () => void config.mutate()}
      />
    );
  if (!config.data) return <PageStatus text="Loading Playbook…" />;
  if (copy) {
    if (!uuid.test(copy) || copyQuery.error) return <PageStatus text="Published play unavailable." />;
    if (!copyQuery.data) return <PageStatus text="Loading published play…" />;
    return <PublishedPlayView address={address} issueId={copy} copy={copyQuery.data} />;
  }
  if (draft) {
    if (draftQuery.error || !uuid.test(draft))
      return (
        <>
          <Link className={`${buttonClass} m-4`} href={base}>
            Back to Playbook
          </Link>
          <PageStatus text={draftQuery.error ? playbookError(draftQuery.error) : "Draft unavailable."} />
        </>
      );
    if (!draftQuery.data) return <PageStatus text="Loading draft…" />;
    return (
      <DraftForm
        key={draftQuery.data.id}
        address={address}
        config={config.data}
        initial={draftQuery.data}
        onExit={() => router.push(base)}
        onCreate={(entry, assign) => {
          setAssignmentPlay(assign ? entry.id : null);
          router.replace(`${base}?play=${entry.id}`);
        }}
      />
    );
  }
  if (play) {
    if (playQuery.error || !uuid.test(play))
      return (
        <>
          <Link className={`${buttonClass} m-4`} href={base}>
            Back to Playbook
          </Link>
          <PageStatus text={playQuery.error ? playbookError(playQuery.error) : "Play unavailable."} />
        </>
      );
    if (!playQuery.data) return <PageStatus text="Loading play…" />;
    return (
      <PlayEditor
        key={playQuery.data.id}
        address={address}
        initial={playQuery.data}
        href={base}
        startAssignment={assignmentPlay === play}
        clearAssignment={() => setAssignmentPlay(null)}
      />
    );
  }
  return <Library address={address} base={base} config={config.data} />;
}

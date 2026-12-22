"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import type { ProgramAddress } from "@/services/playbook.service";
import { playbookDraftKey, playbookError, playbookService, playbookStatus } from "@/services/playbook.service";
import { DraftForm } from "./draft-form";
import { buttonClass } from "./fields";
import { PlayEditor } from "./play-editor";
import { PublishedPlayView } from "./published-play";
import { playbookDetailPath, programPagesPath } from "./routes";
import { usePlaybookConfig } from "./use-playbook-config";

const uuid = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const detailOptions = { shouldRetryOnError: false, revalidateOnFocus: false };

function PageStatus({ text, back, retry }: { text: string; back?: string; retry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-page-x py-4 text-sm">
      {back && (
        <Link className={buttonClass} href={back}>
          Back to Pages
        </Link>
      )}
      <span role={retry ? "alert" : "status"}>{text}</span>
      {retry && (
        <button className={buttonClass} type="button" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function PlaybookDetail({ workspaceSlug, projectId }: ProgramAddress) {
  const address = { workspaceSlug, projectId };
  const router = useRouter();
  const params = useSearchParams();
  const draft = params.get("draft");
  const play = params.get("play");
  const copy = params.get("copy");
  const action = params.get("action");
  const base = programPagesPath(address);
  const config = usePlaybookConfig(address, Boolean(draft || play || copy));
  const allowed = Boolean(config.data && !config.error);
  const draftQuery = useSWR(
    allowed && draft && uuid.test(draft) ? playbookDraftKey(address, draft) : null,
    () => playbookService.draft(address, draft!),
    detailOptions
  );
  const playQuery = useSWR(
    allowed && play && uuid.test(play) ? ["playbook-play", workspaceSlug, projectId, play] : null,
    () => playbookService.play(address, play!),
    { ...detailOptions, revalidateOnMount: true }
  );
  const copyQuery = useSWR(
    allowed && copy && uuid.test(copy) ? ["playbook-copy", workspaceSlug, projectId, copy] : null,
    () => playbookService.copy(address, copy!),
    detailOptions
  );

  if (!draft && !play && !copy) return <PageStatus back={base} text="No play selected." />;
  if (config.error)
    return (
      <PageStatus
        back={base}
        text={playbookError(config.error)}
        retry={playbookStatus(config.error) === 403 ? undefined : () => void config.mutate()}
      />
    );
  if (!config.data) return <PageStatus text="Loading play…" />;
  if (copy) {
    if (!uuid.test(copy) || copyQuery.error) return <PageStatus back={base} text="Published play unavailable." />;
    if (!copyQuery.data) return <PageStatus text="Loading published play…" />;
    return <PublishedPlayView address={address} issueId={copy} copy={copyQuery.data} />;
  }
  if (draft) {
    if (draftQuery.error || !uuid.test(draft))
      return (
        <PageStatus back={base} text={draftQuery.error ? playbookError(draftQuery.error) : "Draft unavailable."} />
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
          router.replace(playbookDetailPath(address, "play", entry.id, assign ? "assign" : undefined));
        }}
      />
    );
  }
  if (!play || playQuery.error || !uuid.test(play)) return <PageStatus back={base} text="Play unavailable." />;
  if (!playQuery.data) return <PageStatus text="Loading play…" />;
  return (
    <PlayEditor
      key={playQuery.data.id}
      address={address}
      initial={playQuery.data}
      href={base}
      startAssignment={action === "assign"}
      focusName={action === "edit"}
      clearAssignment={() => router.replace(playbookDetailPath(address, "play", play), { scroll: false })}
    />
  );
}

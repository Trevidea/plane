"use client";

import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import type { ProgramAddress } from "@/services/playbook.service";
import { playbookDraftKey, playbookError, playbookService, playbookStatus } from "@/services/playbook.service";
import { DraftForm } from "./draft-form";
import { PlayEditorPending } from "./editor-loading";
import { buttonClass } from "./fields";
import { PlayEditor } from "./play-editor";
import { PublishedPlayLayout, PublishedPlaySkeleton, PublishedPlayView } from "./published-play";
import { playAssignmentsPath, playbookDetailPath, programPagesPath } from "./routes";
import { usePlaybookConfig } from "./use-playbook-config";

const uuid = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const detailOptions = { shouldRetryOnError: false, revalidateOnFocus: false };

function PageStatus({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-page-x py-4 text-sm">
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

  if (copy !== null) {
    const fromAssignment = params.get("fromAssignment") ?? "";
    const fromPlay = params.get("fromPlay") ?? "";
    const back = playAssignmentsPath(address, {
      assignment: uuid.test(fromAssignment) ? fromAssignment : undefined,
      play: uuid.test(fromPlay) ? fromPlay : undefined,
      status: params.get("fromStatus") === "archived" ? "archived" : "active",
    });
    return (
      <PublishedPlayLayout back={back}>
        {!uuid.test(copy) ? (
          <PageStatus text="Published play unavailable." />
        ) : config.error ? (
          <PageStatus
            text={playbookError(config.error)}
            retry={playbookStatus(config.error) === 403 ? undefined : () => void config.mutate()}
          />
        ) : copyQuery.error ? (
          <PageStatus text="Published play unavailable." />
        ) : copyQuery.data ? (
          <PublishedPlayView address={address} issueId={copy} copy={copyQuery.data} />
        ) : (
          <PublishedPlaySkeleton />
        )}
      </PublishedPlayLayout>
    );
  }
  if (!draft && !play)
    return (
      <PlayEditorPending back={base}>
        <PageStatus text="No play selected." />
      </PlayEditorPending>
    );
  if (config.error)
    return (
      <PlayEditorPending back={base} draft={Boolean(draft)}>
        <PageStatus
          text={playbookError(config.error)}
          retry={playbookStatus(config.error) === 403 ? undefined : () => void config.mutate()}
        />
      </PlayEditorPending>
    );
  if (!config.data) return <PlayEditorPending back={base} draft={Boolean(draft)} />;
  if (draft) {
    if (draftQuery.error || !uuid.test(draft))
      return (
        <PlayEditorPending back={base} draft>
          <PageStatus text={draftQuery.error ? playbookError(draftQuery.error) : "Draft unavailable."} />
        </PlayEditorPending>
      );
    if (!draftQuery.data) return <PlayEditorPending back={base} draft />;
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
  if (!play || playQuery.error || !uuid.test(play))
    return (
      <PlayEditorPending back={base}>
        <PageStatus text="Play unavailable." />
      </PlayEditorPending>
    );
  if (!playQuery.data) return <PlayEditorPending back={base} />;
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

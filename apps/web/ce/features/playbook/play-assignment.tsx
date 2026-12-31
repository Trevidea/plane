import { useRef, useState } from "react";
import Link from "next/link";
import useSWR, { useSWRConfig } from "swr";
import { v4 as uuidv4 } from "uuid";
import { Dialog } from "@headlessui/react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Button, EModalWidth, Loader, ModalCore } from "@plane/ui";
import {
  CreateCardModal,
  PlayPublishRejected,
} from "@/components/issues/issue-detail/sg-event-detail-page/create-card-modal";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { useUser } from "@/hooks/store/user";
import type { ProgramAddress, SavedPlay } from "@/services/playbook.service";
import { diagramUrl, playbookError, playbookService, playbookStatus } from "@/services/playbook.service";
import { RosterService } from "@/services/roster.service";
import { AssignmentFilm } from "./assignment-film";
import { prefillAssignmentFilm } from "./assignment-film-selection";
import { playAssignmentsPath } from "./routes";
import { usePlaybookConfig } from "./use-playbook-config";

const roster = new RosterService();

function CreateCardSkeleton() {
  return (
    <>
      <p role="status" className="sr-only">
        Loading assignment draft
      </p>
      <div
        aria-hidden="true"
        className="grid items-start gap-5 motion-safe:animate-pulse md:grid-cols-[280px_minmax(0,1fr)]"
      >
        <div className="space-y-2 md:border-r md:border-custom-border-200 md:pr-5">
          <Loader.Item width="3rem" height="1.25rem" />
          <Loader.Item width="70%" height="1.5rem" />
          <div className="h-24 md:h-52">
            <Loader.Item width="100%" height="100%" />
          </div>
        </div>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Loader.Item width="4rem" height="1rem" />
            <div className="grid grid-cols-2 gap-2">
              <Loader.Item width="100%" height="2.5rem" />
              <Loader.Item width="100%" height="2.5rem" />
            </div>
            <Loader.Item width="100%" height="2.5rem" />
          </div>
          <div className="grid gap-2">
            <Loader.Item width="5rem" height="1rem" />
            <Loader.Item width="100%" height="2.5rem" />
            <Loader.Item width="100%" height="4rem" />
          </div>
        </div>
      </div>
    </>
  );
}

export function PlayAssignment({
  address,
  play,
  onClose,
}: {
  address: ProgramAddress;
  play: SavedPlay;
  onClose: () => void;
}) {
  const { workspaceSlug, projectId } = address;
  const { getProjectById } = useProject();
  const { fetchProjectStates } = useProjectState();
  const { data: user } = useUser();
  const { mutate } = useSWRConfig();
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const [skipFilmPrefill, setSkipFilmPrefill] = useState(false);
  const project = getProjectById(projectId);
  const config = usePlaybookConfig(address);
  const players = useSWR(
    `PROJECT_ROSTER_${workspaceSlug}_${projectId}`,
    () => roster.getRoster(workspaceSlug, projectId),
    {
      revalidateOnFocus: false,
    }
  );
  const draft = useSWR(
    ["play-assignment-draft", workspaceSlug, projectId, play.id],
    () => playbookService.assignmentDraft(address, play.id),
    { revalidateOnMount: true, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false }
  );
  const linkedFilm = play.film_cards;
  const checkingFilm =
    !draft.error && !draft.isValidating && draft.data?.content === null && linkedFilm.length > 0 && !skipFilmPrefill;
  const film = useSWR(
    checkingFilm ? ["playbook-assignment-film-defaults", workspaceSlug, projectId, play.id, play.revision] : null,
    () => playbookService.filmStatus(address, linkedFilm),
    {
      dedupingInterval: 0,
      revalidateOnMount: true,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      shouldRetryOnError: false,
    }
  );
  const filmError = checkingFilm && !film.isValidating && film.error;
  if (
    draft.error ||
    draft.isValidating ||
    !draft.data ||
    (checkingFilm && (film.isValidating || !film.data || filmError))
  ) {
    return (
      <ModalCore isOpen handleClose={onClose} width={draft.error || filmError ? EModalWidth.LG : EModalWidth.XXXXL}>
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
          <Dialog.Title as="h2" className="shrink-0 px-5 pb-3 pt-4 text-xl font-semibold">
            Create Card
          </Dialog.Title>
          <div className="min-h-0 overflow-y-auto px-5 pb-5">
            {draft.error || filmError ? (
              <p role="alert" className="text-sm">
                {draft.error ? playbookError(draft.error) : "Could not check sharing approval for the linked clips."}
              </p>
            ) : (
              <CreateCardSkeleton />
            )}
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-custom-border-200 px-5 py-3">
            <Button variant="neutral-primary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            {filmError && (
              <Button variant="neutral-primary" size="sm" onClick={() => setSkipFilmPrefill(true)}>
                Continue without film
              </Button>
            )}
            {(draft.error || filmError) && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => void (draft.error ? draft.mutate() : film.mutate()).catch(() => undefined)}
              >
                Retry
              </Button>
            )}
          </div>
        </div>
      </ModalCore>
    );
  }
  const savedDraft = draft.data;
  return (
    <CreateCardModal
      workspaceSlug={workspaceSlug}
      projectId={projectId}
      playlists={[]}
      rows={[]}
      rosterPlayers={players.data ?? []}
      isRosterLoading={players.isLoading}
      hasRosterError={Boolean(players.error)}
      onRetryRoster={() => void players.mutate().catch(() => undefined)}
      onClose={onClose}
      initialContext={{ sport: project?.sport ?? null, level: null, program: project?.name ?? null, season: null }}
      playSource={{
        id: play.id,
        revision: play.revision,
        name: play.name,
        diagram: diagramUrl(address, play.id, "plays"),
        unit: play.unit,
        category: play.category,
        timeZone: user?.user_timezone || "UTC",
        publishBlockedReason:
          config.data && !config.data.sport ? "Set a sport in Program settings before publishing." : undefined,
        initialFilm: checkingFilm ? prefillAssignmentFilm(linkedFilm, film.data?.results ?? []) : [],
        renderFilm: (selected, onChange, disabled) => (
          <AssignmentFilm
            address={address}
            linked={linkedFilm}
            selected={selected}
            onChange={onChange}
            disabled={disabled}
          />
        ),
        draft: savedDraft,
        onSaveDraft: async (content) => {
          try {
            const saved = await playbookService.saveAssignmentDraft(address, play.id, savedDraft, content);
            await draft.mutate(saved, { revalidate: false });
          } catch (error) {
            throw new Error(playbookError(error));
          }
        },
        onDiscardDraft: async () => {
          try {
            await playbookService.discardAssignmentDraft(address, play.id, savedDraft);
            await draft.mutate({ id: null, revision: 0, content: null }, { revalidate: false });
          } catch (error) {
            throw new Error(playbookError(error));
          }
        },
        onPreview: async (ids, groups) => {
          try {
            return await playbookService.previewRecipients(address, play, ids, groups);
          } catch (error) {
            throw new Error(playbookError(error));
          }
        },
        onPublish: async (payload) => {
          const key = JSON.stringify(payload);
          if (attempt.current?.key !== key) attempt.current = { key, id: uuidv4() };
          try {
            const result = await playbookService.publish(address, play, payload, attempt.current.id);
            await draft.mutate({ id: null, revision: 0, content: null }, { revalidate: false });
            await fetchProjectStates(workspaceSlug, projectId).catch(() => undefined);
            window.dispatchEvent(new CustomEvent("coaching-card-created", { detail: { projectId } }));
            setToast({
              type: TOAST_TYPE.SUCCESS,
              title: "Play published",
              message: `Assigned to ${result.card_ids.length} ${result.card_ids.length === 1 ? "player" : "players"}.`,
              actionItems: (
                <Link
                  className="text-sm font-medium underline"
                  href={playAssignmentsPath(address, { assignment: result.publication_id })}
                >
                  View assignment
                </Link>
              ),
            });
          } catch (error) {
            if ([400, 401, 403, 404, 409].includes(playbookStatus(error) ?? 0)) {
              attempt.current = null;
              if (payload.film_approval_ids.length) {
                void mutate(
                  (key) =>
                    Array.isArray(key) &&
                    key[1] === workspaceSlug &&
                    key[2] === projectId &&
                    (key[0] === "playbook-film-status" || key[0] === "playbook-selected-film")
                ).catch(() => undefined);
              }
              throw new PlayPublishRejected(playbookError(error));
            }
            throw new Error(playbookError(error));
          }
        },
      }}
    />
  );
}

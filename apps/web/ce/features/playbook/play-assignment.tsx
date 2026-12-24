import { useRef } from "react";
import Link from "next/link";
import useSWR from "swr";
import { v4 as uuidv4 } from "uuid";
import { Dialog } from "@headlessui/react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Button, EModalWidth, ModalCore } from "@plane/ui";
import {
  CreateCardModal,
  PlayPublishRejected,
} from "@/components/issues/issue-detail/sg-event-detail-page/create-card-modal";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import type { ProgramAddress, SavedPlay } from "@/services/playbook.service";
import { diagramUrl, playbookError, playbookService, playbookStatus } from "@/services/playbook.service";
import { RosterService } from "@/services/roster.service";
import { AssignmentFilm, filmStatusKey } from "./assignment-film";
import { playAssignmentsPath } from "./routes";

const roster = new RosterService();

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
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const project = getProjectById(projectId);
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
  const film = useSWR(
    play.film.length ? filmStatusKey(address, play.film) : null,
    () => playbookService.filmStatus(address, play.film),
    { shouldRetryOnError: false }
  );
  if (draft.error || draft.isValidating || !draft.data || film.isLoading) {
    return (
      <ModalCore isOpen handleClose={onClose} width={EModalWidth.LG}>
        <div className="space-y-3 p-5">
          <Dialog.Title as="h2" className="text-lg font-semibold">
            Create Card
          </Dialog.Title>
          {draft.error ? (
            <p role="alert" className="text-sm">
              {playbookError(draft.error)}
            </p>
          ) : (
            <p role="status" className="text-sm">
              Loading assignment draft…
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="neutral-primary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            {draft.error && (
              <Button variant="primary" size="sm" onClick={() => void draft.mutate().catch(() => undefined)}>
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
        name: play.name,
        diagram: diagramUrl(address, play.id, "plays"),
        unit: play.unit,
        category: play.category,
        initialFilm: film.data?.results.flatMap((clip) => (clip.id ? [clip.id] : [])) ?? [],
        renderFilm: (selected, onChange, disabled) => (
          <AssignmentFilm
            address={address}
            linked={play.film}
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
              throw new PlayPublishRejected(playbookError(error));
            }
            throw new Error(playbookError(error));
          }
        },
      }}
    />
  );
}

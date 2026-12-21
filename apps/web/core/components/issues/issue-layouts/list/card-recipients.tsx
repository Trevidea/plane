import { useContext, useEffect, useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Plus, UsersRound } from "lucide-react";
import type { TIssue } from "@plane/types";
import { Avatar } from "@plane/ui";
import { getFileURL } from "@plane/utils";
import { RosterService } from "@/services/roster.service";
import { AssignmentDialog } from "../kanban/coaching-card-actions";
import { canEditCoachingCardRecipients, getRecipientAssignmentStage } from "../kanban/coaching-card-recipient-policy";
import { CoachingCardStageContext } from "../kanban/coaching-card-stage-context";

const rosterService = new RosterService();
const MAX_AVATARS = 3;

type Props = { issue: TIssue; workspaceSlug: string; readOnly: boolean };

export const CardRecipients = observer(function CardRecipients({ issue, workspaceSlug, readOnly }: Props) {
  const config = useContext(CoachingCardStageContext);
  const [dialog, setDialog] = useState<"edit" | "send" | null>(null);
  const projectId = issue.project_id;
  const card = issue.coaching_card_data;
  const recipients = card?.recipients ?? (card?.player ? [card.player] : []);
  const ids = card?.recipient_ids ?? recipients.map((player) => player.id);
  const { data: roster } = useSWR(
    projectId && ids.length ? ["coaching-card-roster", workspaceSlug, projectId] : null,
    () => rosterService.getRoster(workspaceSlug, projectId!),
    { revalidateOnFocus: false }
  );
  const namesById = new Map(recipients.map((player) => [player.id, player.name]));
  const avatars = ids.slice(0, MAX_AVATARS).map((id) => {
    const player = roster?.find((entry) => entry.program_id === projectId && entry.id === id);
    const name = player?.player_name || namesById.get(id) || "Player";
    namesById.set(id, name);
    return { id, name, src: getFileURL(player?.account_avatar_url ?? "") };
  });
  const names = ids.map((id) => namesById.get(id) || "Player").join(", ");
  const remaining = ids.length - avatars.length;
  const label = names || "Assign players";
  const editable = !readOnly && !issue.archived_at && canEditCoachingCardRecipients(config, issue.state_id);
  const assignedStage = getRecipientAssignmentStage(config);
  const canSend = editable && ids.length > 0 && assignedStage?.id === issue.state_id;
  useEffect(() => {
    if (!editable || (dialog === "send" && !canSend)) setDialog(null);
  }, [editable, canSend, dialog]);
  const hint = editable
    ? "Select linked roster players"
    : !readOnly && !issue.archived_at && config
      ? `Move the card back to ${assignedStage?.name ?? "the assignment stage"} to edit recipients.`
      : "Recipients are read-only.";
  if (!projectId) return null;
  return (
    <>
      <button
        type="button"
        aria-label={`Roster recipients: ${label}. ${hint}`}
        title={[names, hint].filter(Boolean).join("\n")}
        aria-disabled={!editable}
        className="inline-flex items-center rounded-full text-xs text-custom-text-200 focus-visible:ring-2 focus-visible:ring-custom-primary-100 aria-disabled:cursor-default"
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          if (editable) setDialog("edit");
        }}
      >
        {avatars.length ? (
          <span className="flex -space-x-1.5" aria-hidden="true">
            {avatars.map(({ id, name, src }) => (
              <span key={id} className="rounded-full ring-1 ring-custom-background-100">
                <Avatar name={name} src={src} size={20} showTooltip={false} />
              </span>
            ))}
            {remaining > 0 && (
              <span className="grid size-5 place-items-center text-[10px] rounded-full bg-custom-background-80 font-medium text-custom-text-200 ring-1 ring-custom-background-100">
                +{remaining}
              </span>
            )}
          </span>
        ) : (
          <span className="inline-flex h-5 items-center gap-1 rounded border border-custom-border-300 px-1.5 hover:bg-custom-background-80">
            <UsersRound className="size-3 shrink-0" />
            {label}
          </span>
        )}
      </button>
      {canSend && (
        <button
          type="button"
          aria-label="Send card to more players"
          title="Send card to more players"
          className="inline-grid size-5 shrink-0 place-items-center rounded-full border border-dashed border-custom-border-300 text-custom-text-300 hover:border-custom-primary-100 hover:text-custom-primary-100 focus-visible:ring-2 focus-visible:ring-custom-primary-100"
          onClick={(event) => {
            event.stopPropagation();
            event.preventDefault();
            setDialog("send");
          }}
        >
          <Plus className="size-3.5" />
        </button>
      )}
      {((dialog === "edit" && editable) || (dialog === "send" && canSend)) && (
        <div onClick={(event) => event.stopPropagation()}>
          <AssignmentDialog
            issue={issue}
            config={config}
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            addOnly={dialog === "send"}
            onClose={() => setDialog(null)}
            onChanged={() => window.dispatchEvent(new CustomEvent("coaching-card-updated", { detail: { projectId } }))}
          />
        </div>
      )}
    </>
  );
});

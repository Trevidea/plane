import { useState } from "react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { beginWorkflow, failWorkflow } from "@/helpers/workflow-diagnostics";
import { RosterService } from "@/services/roster.service";
import type { Behind, Card, Player } from "../model";
import { isLinked, plural } from "../model";
import { teamOverviewService } from "../services/team-overview.service";

const roster = new RosterService();
export const filmReminderMessage = "Please review the film on this card when you have a chance. Thank you!";
type Reminder = { player: Player; card: Card };
type Action = { kind: "approve" | "decline" | "resend"; player: Player } | { kind: "nudge"; recipients: Reminder[] };

export function useOverviewActions(
  workspaceSlug: string,
  projectId: string,
  userId: string,
  refresh: () => Promise<unknown>
) {
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [nudged, setNudged] = useState(new Set<string>());
  const eligible = ({ player, cards }: Behind) => {
    const card = cards.find((c) => c.coach_id === userId);
    return isLinked(player) && card ? { player, card } : null;
  };
  const nudge = (items: Behind[]) => {
    const recipients = items.flatMap((item) => (nudged.has(item.player.id) ? [] : (eligible(item) ?? [])));
    if (recipients.length) setAction({ kind: "nudge", recipients });
  };

  const submit = async () => {
    if (!action || busy) return;
    setBusy(true);
    const measurement = beginWorkflow(
      workspaceSlug,
      projectId,
      "coaching-card",
      action.kind === "nudge" ? "team-overview-reminder" : "team-overview-roster"
    );
    try {
      if (action.kind === "nudge") {
        const sent: string[] = [];
        let failed = 0;
        // One private thread per player. Limit concurrent writes for larger rosters.
        for (const { player, card } of action.recipients) {
          try {
            await teamOverviewService.sendFilmReminder({
              workspaceSlug,
              projectId,
              cardId: card.id,
              coachId: userId,
              recipientId: player.user!,
              message: filmReminderMessage,
            });
            sent.push(player.id);
          } catch {
            failed += 1;
          }
        }
        setNudged((previous) => new Set([...previous, ...sent]));
        if (failed) measurement?.unverified();
        else measurement?.complete();
        setToast({
          type: failed ? TOAST_TYPE.ERROR : TOAST_TYPE.SUCCESS,
          title: `${plural(sent.length, "reminder")} sent${failed ? `, ${failed} failed` : ""}`,
        });
      } else {
        const id = action.player.id;
        if (action.kind === "approve") await roster.approvePlayer(workspaceSlug, projectId, id);
        if (action.kind === "decline") await roster.declinePlayer(workspaceSlug, projectId, id);
        if (action.kind === "resend") await roster.resendPlayerInvitation(workspaceSlug, projectId, id);
        setToast({
          type: TOAST_TYPE.SUCCESS,
          title: { approve: "Player approved", decline: "Join request declined", resend: "Invitation queued" }[
            action.kind
          ],
        });
        await refresh();
        measurement?.complete();
      }
      setAction(null);
    } catch (error) {
      failWorkflow(measurement, error);
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not update the roster",
        message: "Refresh and check the player’s current status before trying again.",
      });
    } finally {
      setBusy(false);
    }
  };
  const dismiss = () => {
    if (!busy) setAction(null);
  };

  return { action, busy, confirm: setAction, dismiss, eligible, nudged, nudge, submit };
}

export type OverviewActions = ReturnType<typeof useOverviewActions>;

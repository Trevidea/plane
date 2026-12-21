import { useState } from "react";
import { Bell, Check } from "lucide-react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { AlertModalCore } from "@plane/ui";
import { cn } from "@plane/utils";
import { privateMessage, privateReply } from "@/components/issues/peek-overview/coaching-card/private-thread-model";
import { RosterService } from "@/services/roster.service";
import type { Behind, Card, Player } from "./model";
import { isLinked, plural } from "./model";
import { age, hoverRow, meta, mini, PlayerName, row, shortAge, success, warning } from "./ui";

const roster = new RosterService();
const reminder = "Please review the film on this card when you have a chance. Thank you!";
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
    try {
      if (action.kind === "nudge") {
        const sent: string[] = [];
        // One private thread per player. Limit concurrent writes for larger rosters.
        for (const { player, card } of action.recipients) {
          try {
            const result = await roster.post(
              `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${projectId}/coaching-cards/${card.id}/private-threads/${player.user}/`,
              {
                ...privateReply(reminder),
                client_id: `film-reminder-${new Date().toISOString().slice(0, 10)}`,
              }
            );
            privateMessage(result.data, card.id, userId, player.user!);
            sent.push(player.id);
          } catch {
            /* Continue so the final count reflects successful deliveries. */
          }
        }
        setNudged((previous) => new Set([...previous, ...sent]));
        const failed = action.recipients.length - sent.length;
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
      }
      setAction(null);
    } catch {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not update the roster",
        message: "Refresh and check the player’s current status before trying again.",
      });
    } finally {
      setBusy(false);
    }
  };
  const label =
    action &&
    { approve: "Approve", decline: "Decline", resend: "Resend invitation", nudge: "Send reminder" }[action.kind];
  const confirmation = action && label && (
    <AlertModalCore
      isOpen
      isSubmitting={busy}
      handleClose={() => !busy && setAction(null)}
      handleSubmit={() => void submit()}
      variant={action.kind === "decline" ? "danger" : "primary"}
      title={
        action.kind === "nudge"
          ? `Send ${plural(action.recipients.length, "private reminder")}?`
          : `${label}${action.kind === "resend" ? " to" : ""} ${action.player.player_name}?`
      }
      primaryButtonText={{ default: label, loading: "Working…" }}
      content={
        action.kind === "nudge" ? (
          <>
            “{reminder}”
            <span className="mt-3 block max-h-40 overflow-y-auto text-xs">
              {action.recipients.map(({ player, card }) => (
                <span key={player.id} className="block">
                  {player.player_name} · {card.name}
                </span>
              ))}
            </span>
          </>
        ) : action.kind === "resend" ? (
          "Send another email to the address on this player’s open invitation?"
        ) : (
          <>
            <span className="mb-2 block break-words">
              {action.player.registration_name} {action.player.registration_email}
            </span>
            {action.kind === "approve"
              ? "This links the account to this roster entry and grants program access."
              : action.player.status === "pending"
                ? "The pending roster entry will be removed. The player’s account will remain."
                : "The existing roster entry and tagging history will remain. The account will not be linked."}
          </>
        )
      }
    />
  );
  return { confirm: setAction, eligible, nudged, nudge, confirmation };
}

export type Actions = ReturnType<typeof useOverviewActions>;

export function RequestRow({ player, actions, expanded }: { player: Player; actions: Actions; expanded?: boolean }) {
  return (
    <div className={cn(row, "flex-wrap py-2")}>
      <div className="flex min-w-36 flex-1 items-center gap-2.5">
        <PlayerName player={player} />
      </div>
      {!expanded && <span className={cn(meta, "hidden @6xl:block")}>{age(player.requested_at!)}</span>}
      {expanded && (
        <div className={cn(meta, "w-full break-words")}>
          {player.registration_name} {player.registration_email} · Requested {age(player.requested_at!)}
        </div>
      )}
      <div className="ml-auto flex gap-2">
        <button
          className={mini}
          aria-label={`Decline ${player.player_name}`}
          onClick={() => actions.confirm({ kind: "decline", player })}
        >
          Decline
        </button>
        <button
          className={cn(mini, success, "border-green-600/30 bg-green-600/10 hover:bg-green-600/20")}
          aria-label={`Approve ${player.player_name}`}
          onClick={() => actions.confirm({ kind: "approve", player })}
        >
          Approve
        </button>
      </div>
    </div>
  );
}

export function BehindRow({ item, actions, open }: { item: Behind; actions: Actions; open: () => void }) {
  const { player, clips, oldest } = item;
  const nudged = actions.nudged.has(player.id);
  const canSend = actions.eligible(item);
  return (
    <div className={cn(hoverRow, "group")}>
      <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={open}>
        <PlayerName player={player} />
        <span className={cn(warning, "shrink-0 rounded-full bg-orange-500/10 px-2 py-0.5 text-[11.5px] font-medium")}>
          {plural(clips, "clip")}
        </span>
      </button>
      {nudged ? (
        <span className={cn(success, "flex items-center gap-1 text-xs")}>
          <Check size={13} />
          Nudged
        </span>
      ) : (
        <>
          <span
            title={age(oldest)}
            className={cn(
              meta,
              "min-w-[64px] text-right",
              canSend && "hidden [@media(hover:hover)]:block group-hover:!hidden group-focus-within:!hidden"
            )}
          >
            oldest {shortAge(oldest)}
          </span>
          {canSend && (
            <button
              aria-label={`Nudge ${player.player_name}`}
              className={cn(
                mini,
                "[@media(hover:hover)]:sr-only group-hover:not-sr-only group-focus-within:not-sr-only"
              )}
              onClick={() => actions.nudge([item])}
            >
              <Bell size={13} />
              Nudge
            </button>
          )}
        </>
      )}
    </div>
  );
}

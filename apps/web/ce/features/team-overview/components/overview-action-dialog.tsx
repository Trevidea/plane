import { AlertModalCore } from "@plane/ui";
import type { OverviewActions } from "../hooks/use-overview-actions";
import { filmReminderMessage } from "../hooks/use-overview-actions";
import { plural } from "../model";

export function OverviewActionDialog({
  action,
  busy,
  dismiss,
  submit,
}: Pick<OverviewActions, "action" | "busy" | "dismiss" | "submit">) {
  if (!action) return null;
  const label = { approve: "Approve", decline: "Decline", resend: "Resend invitation", nudge: "Send reminder" }[
    action.kind
  ];
  return (
    <AlertModalCore
      isOpen
      isSubmitting={busy}
      handleClose={dismiss}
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
            “{filmReminderMessage}”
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
}

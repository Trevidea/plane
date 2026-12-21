import { Bell, Check, ChevronRight } from "lucide-react";
import { cn } from "@plane/utils";
import type { OverviewActions } from "../hooks/use-overview-actions";
import type { Behind, Player } from "../model";
import { isLinked, plural } from "../model";
import { age, shortAge } from "../utils/format-age";
import { hoverRow, Initials, meta, mini, row, success, warning } from "./overview-ui";

export function PlayerName({ player }: { player: Player }) {
  return (
    <>
      <Initials name={player.player_name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{player.player_name}</span>
        <span className={cn(meta, "block truncate")}>
          {[
            player.jersey_number && `#${player.jersey_number}`,
            player.position,
            player.class_year &&
              (/^\d{4}$/.test(player.class_year) ? `Class of ${player.class_year}` : player.class_year),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
    </>
  );
}

export function PlayerRow({ player, onClick }: { player: Player; onClick: () => void }) {
  return (
    <button className={hoverRow} onClick={onClick}>
      <PlayerName player={player} />
      <span className={cn("text-[12px]", isLinked(player) ? success : warning)}>
        {isLinked(player) ? "Linked" : player.requested_at ? "Pending" : "Not linked"}
      </span>
      <ChevronRight size={14} />
    </button>
  );
}

export function RequestRow({
  player,
  actions,
  expanded,
}: {
  player: Player;
  actions: Pick<OverviewActions, "confirm">;
  expanded?: boolean;
}) {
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

export function BehindRow({
  item,
  actions,
  open,
}: {
  item: Behind;
  actions: Pick<OverviewActions, "eligible" | "nudged" | "nudge">;
  open: () => void;
}) {
  const { player, clips, oldest } = item;
  const nudged = actions.nudged.has(player.id);
  const canSend = actions.eligible(item);
  return (
    <div className={cn(hoverRow, "group focus-within:bg-custom-background-80/60")}>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={open}>
        <PlayerName player={player} />
        <span className={cn(warning, "shrink-0 rounded-full bg-orange-500/10 px-2 py-0.5 text-[11.5px] font-medium")}>
          {plural(clips, "clip")}
        </span>
      </button>
      <div className="grid min-w-20 shrink-0 items-center justify-items-end whitespace-nowrap">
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
                "col-start-1 row-start-1",
                canSend && "hidden [@media(hover:hover)]:block group-hover:invisible group-focus-within:invisible"
              )}
            >
              oldest {shortAge(oldest)}
            </span>
            {canSend && (
              <button
                type="button"
                aria-label={`Nudge ${player.player_name}`}
                className={cn(
                  mini,
                  "col-start-1 row-start-1 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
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
    </div>
  );
}

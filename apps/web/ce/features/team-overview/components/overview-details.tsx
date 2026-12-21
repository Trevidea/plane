import Link from "next/link";
import { ArrowRight, Bell, ChevronRight } from "lucide-react";
import { cn } from "@plane/utils";
import { groupPositions, positionName } from "@/plane-web/features/roster/utils/roster-group-positions";
import type { OverviewActions } from "../hooks/use-overview-actions";
import type { ActivityType, Overview, OverviewData, Period, Player } from "../model";
import { isLinked, percentage, periods, plural, rate } from "../model";
import { ActivityFeed } from "./activity-feed";
import { CardList } from "./overview-card-list";
import { Bar, Drawer, Empty, hoverRow, meta, mini, row } from "./overview-ui";
import { BehindRow, PlayerName, PlayerRow, RequestRow } from "./player-rows";

export type OverviewDetail =
  | { kind: "roster" | "assigned" | "film" | "behind" | "activity" }
  | { kind: "stage" | "coach" | "position"; id: string }
  | { kind: "requests"; position?: string }
  | { kind: "player"; id: string; position?: string };

type Props = {
  overview: Overview;
  data: OverviewData;
  base: string;
  period: Period;
  actions: OverviewActions;
  detail: OverviewDetail;
  close: () => void;
  openPosition: (key: string) => void;
  openPlayer: (player: Player) => void;
  filter: ActivityType;
  setFilter: (value: ActivityType) => void;
};

const section = "mb-1 mt-5 text-[13px] font-medium first:mt-0";
export function OverviewDetails({
  overview: o,
  data,
  base,
  period,
  actions,
  detail,
  close,
  openPosition,
  openPlayer,
  filter,
  setFilter,
}: Props) {
  const rosterLink = (
    <Link href={base + "/roster"} className={mini}>
      Open Roster <ArrowRight size={14} />
    </Link>
  );
  const cardList = { base, identifier: data.identifier };
  const playerRow = (player: Player) => (
    <PlayerRow key={player.id} player={player} onClick={() => openPlayer(player)} />
  );
  switch (detail.kind) {
    case "roster": {
      const unlinked = o.players.filter((p) => !isLinked(p));
      return (
        <Drawer
          close={close}
          caption="Players on roster"
          title={plural(o.players.length, "player")}
          footer={rosterLink}
        >
          <h3 className={section}>Not linked yet · {unlinked.length}</h3>
          {unlinked.length ? unlinked.map(playerRow) : <p className={meta}>No unlinked accounts.</p>}
          <h3 className={section}>By position group</h3>
          {groupPositions(o.groups.keys()).map((key) => (
            <button key={key} className={hoverRow} onClick={() => openPosition(key)}>
              <span className="flex-1">{positionName(key)}</span>
              <span className={meta}>{plural(o.groups.get(key)!.length, "player")}</span>
              <ChevronRight size={14} />
            </button>
          ))}
        </Drawer>
      );
    }
    case "requests":
      return (
        <Drawer
          close={close}
          caption="Waiting for approval"
          title={plural(o.requests.length, "join request")}
          footer={
            <Link className={mini} href={base + "/roster?view=join-requests"}>
              Open join requests <ArrowRight size={14} />
            </Link>
          }
        >
          {o.requests.length ? (
            o.requests.map((p) => <RequestRow key={p.id} player={p} actions={actions} expanded />)
          ) : (
            <Empty>All caught up. No requests waiting.</Empty>
          )}
        </Drawer>
      );
    case "stage":
    case "coach":
    case "assigned": {
      const stage = detail.kind === "stage" ? o.stages.find((s) => s.id === detail.id) : undefined;
      const coach = detail.kind === "coach" ? o.coaches.find(([id]) => id === detail.id)?.[1] : undefined;
      const cards = detail.kind === "assigned" ? o.assigned : (stage?.cards ?? coach?.cards ?? []);
      return (
        <Drawer
          close={close}
          caption={stage ? "Stage" : coach ? "Active cards by coach" : "Cards assigned"}
          title={`${stage?.name || coach?.name || periods[period]} · ${plural(cards.length, "card")}`}
          footer={
            <Link href={base + "/issues"} className={mini}>
              Open Cards <ArrowRight size={14} />
            </Link>
          }
        >
          <CardList {...cardList} cards={cards} />
        </Drawer>
      );
    }
    case "film":
      return (
        <Drawer
          close={close}
          caption={`Film reviewed · ${periods[period]}`}
          title={`${o.film.reviewed} of ${o.film.total} assignments reviewed`}
        >
          <p className={meta}>
            Each player’s completed review of a card with film counts once, regardless of the number of clips on that
            card.
          </p>
          <h3 className={section}>By position group</h3>
          {o.filmByGroup.size ? (
            groupPositions(o.filmByGroup.keys()).map((key) => {
              const stats = o.filmByGroup.get(key)!;
              const width = rate(stats) ?? 0;
              return (
                <Bar
                  key={key}
                  label={positionName(key)}
                  value={percentage(stats)}
                  width={width}
                  color={width < 75 ? "#fd9038" : "#43b05c"}
                  onClick={() => openPosition(key)}
                />
              );
            })
          ) : (
            <Empty>No film assigned in this period.</Empty>
          )}
        </Drawer>
      );
    case "position": {
      const players = o.groups.get(detail.id) ?? [];
      return (
        <Drawer
          close={close}
          caption="Position group"
          title={`${positionName(detail.id)} · ${plural(players.length, "player")}`}
        >
          {players.length ? players.map(playerRow) : <Empty>No players in this group.</Empty>}
        </Drawer>
      );
    }
    case "behind": {
      const count = o.behind.filter((item) => actions.eligible(item) && !actions.nudged.has(item.player.id)).length;
      return (
        <Drawer
          close={close}
          caption="Behind on film"
          title={`${plural(o.behind.length, "player")} with film to review`}
          footer={
            count > 0 && (
              <button className={mini} onClick={() => actions.nudge(o.behind)}>
                <Bell size={14} />
                Nudge all {count}
              </button>
            )
          }
        >
          <p className={cn(meta, "mb-3")}>
            You can send one private reminder per linked player on a card you assigned.
          </p>
          {o.behind.map((item) => (
            <BehindRow key={item.player.id} item={item} actions={actions} open={() => openPlayer(item.player)} />
          ))}
        </Drawer>
      );
    }
    case "player": {
      const player = data.players.find((p) => p.id === detail.id);
      if (!player)
        return (
          <Drawer close={close} caption="Player" title="Player unavailable">
            <Empty>This roster entry is no longer available.</Empty>
          </Drawer>
        );
      const item = o.behind.find((b) => b.player.id === player.id);
      const cards = o.cards.filter((c) => c.recipient_ids.includes(player.id));
      return (
        <Drawer
          close={close}
          caption="Player"
          title={player.player_name}
          footer={
            <>
              {item && actions.eligible(item) && !actions.nudged.has(player.id) && (
                <button className={mini} onClick={() => actions.nudge([item])}>
                  <Bell size={14} />
                  Nudge
                </button>
              )}
              {player.invitation_delivery && player.invitation_delivery.retry_after === null && (
                <button className={mini} onClick={() => actions.confirm({ kind: "resend", player })}>
                  Resend invite
                </button>
              )}
              <Link href={`${base}/roster?player=${player.id}`} className={mini}>
                Open profile <ArrowRight size={14} />
              </Link>
            </>
          }
        >
          <div className={row}>
            <PlayerName player={player} />
            <span className={meta}>{isLinked(player) ? "Linked" : "Not linked"}</span>
          </div>
          {item && <p className={cn(meta, "mt-3")}>{plural(item.clips, "clip")} on cards awaiting review.</p>}
          <h3 className={section}>Assigned cards · {cards.length}</h3>
          <CardList {...cardList} cards={cards} />
        </Drawer>
      );
    }
    case "activity":
      return (
        <Drawer close={close} caption="Team Activity" title="Recent activity">
          <ActivityFeed
            activity={o.activity}
            filter={filter}
            setFilter={setFilter}
            base={base}
            openPlayer={openPlayer}
            expanded
          />
        </Drawer>
      );
  }
}

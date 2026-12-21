import type { IRosterPlayer } from "@plane/types";

export type Player = Pick<
  IRosterPlayer,
  | "id"
  | "player_name"
  | "jersey_number"
  | "position"
  | "status"
  | "user"
  | "class_year"
  | "registration_name"
  | "registration_email"
  | "created_at"
  | "invitation_delivery"
> & { requested_at: string | null; approved_at: string | null };

export type Card = {
  id: string;
  name: string;
  sequence_id: number;
  state_id: string;
  target_date: string | null;
  created_at: string;
  assigned_at: string | null;
  coach: string;
  coach_id: string | null;
  recipient_ids: string[];
  viewed_by: Record<string, string>;
  clip_count: number;
};

export type ScheduledEvent = {
  id: string;
  name: string;
  category: string | null;
  event_date: string;
  start_time: string | null;
  archived_at: string | null;
  state_group: string;
};

export type OverviewData = {
  name: string;
  identifier: string;
  season_start: string | null;
  season_end: string | null;
  players: Player[];
  stages: { id: string; color: string; name: string; group: string; lifecycle_role: string }[];
  cards: Card[];
  changes: { issue_id: string; actor: string | null; to_stage_name: string; changed_at: string }[];
  upcoming_events?: ScheduledEvent[];
  past_events?: ScheduledEvent[];
};

export const periods = { today: "Today", week: "This week", month: "Last 30 days", season: "Season to date" };
export type Period = keyof typeof periods;
export const activityTypes = ["All", "Cards", "Film", "Roster"] as const;
export type ActivityType = (typeof activityTypes)[number];
export type Activity = {
  type: Exclude<ActivityType, "All">;
  actor: string;
  action: string;
  subject: string;
  date: string;
  card?: Card;
  player?: Player;
};

export const positionOf = (player: Player) => player.position?.trim().toUpperCase() || "";
export const isLinked = (player: Player) => Boolean(player.user && !player.requested_at);
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function periodBounds(period: Period, data: OverviewData, now: Date) {
  const midnight = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).getTime();
  if (period === "season") {
    const start = data.season_start ? Date.parse(data.season_start + "T00:00:00") : -Infinity;
    const end = data.season_end ? Date.parse(data.season_end + "T23:59:59.999") : Infinity;
    return { start, end: Math.min(now.getTime(), end), previous: start };
  }
  const offset = period === "month" ? -29 : period === "week" ? -((now.getDay() + 6) % 7) : 0;
  const days = period === "month" ? 30 : period === "week" ? 7 : 1;
  return { start: midnight(offset), end: now.getTime(), previous: midnight(offset - days) };
}

export type FilmStats = { total: number; reviewed: number };
export const rate = ({ total, reviewed }: FilmStats) => (total ? Math.round((100 * reviewed) / total) : null);
export const percentage = (stats: FilmStats) => (stats.total ? `${rate(stats)}%` : "—");

function activityFeed(data: OverviewData, players: Player[], cards: Card[]) {
  const activity: Activity[] = [];
  const byPlayer = new Map(players.map((p) => [p.id, p]));
  const byCard = new Map(cards.map((c) => [c.id, c]));
  for (const player of players) {
    const { player_name: actor, requested_at, approved_at, created_at } = player;
    activity.push({
      type: "Roster",
      actor,
      action: requested_at ? "requested to join" : approved_at ? "joined" : "was added to",
      subject: data.name,
      date: requested_at || approved_at || created_at,
      player,
    });
  }
  for (const card of cards) {
    activity.push({
      type: "Cards",
      actor: card.coach,
      action: card.assigned_at ? "assigned" : "created",
      subject: card.name,
      date: card.assigned_at || card.created_at,
      card,
    });
    for (const [id, date] of Object.entries(card.viewed_by)) {
      const player = byPlayer.get(id);
      if (player && date)
        activity.push({
          type: card.clip_count ? "Film" : "Cards",
          actor: player.player_name,
          action: "reviewed",
          subject: card.name,
          date,
          card,
        });
    }
  }
  for (const change of data.changes) {
    const card = byCard.get(change.issue_id);
    if (card)
      activity.push({
        type: "Cards",
        actor: change.actor || "System",
        action: "moved",
        subject: `${card.name} to ${change.to_stage_name}`,
        date: change.changed_at,
        card,
      });
  }
  return activity.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

export type Behind = { player: Player; cards: Card[]; clips: number; oldest: number };

export function buildOverview(data: OverviewData, period: Period, position: string | null, now = new Date()) {
  const { start, end, previous } = periodBounds(period, data, now);
  const groups = new Map<string, Player[]>();
  const current = data.players.filter((p) => p.status === "active" || p.status === "injured");
  for (const player of current) {
    const key = positionOf(player);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(player);
  }
  const players = position === null ? current : (groups.get(position) ?? []);
  const members = new Map(players.map((p) => [p.id, p]));
  const visiblePlayers = data.players.filter((p) => position === null || positionOf(p) === position);
  const requests = visiblePlayers
    .filter((p) => p.requested_at)
    .sort((a, b) => Date.parse(a.requested_at!) - Date.parse(b.requested_at!));
  const cards =
    position === null ? data.cards : data.cards.filter((c) => c.recipient_ids.some((id) => members.has(id)));
  const order = ["backlog", "unstarted", "started", "completed", "cancelled"];
  const stages = data.stages
    .map((stage) => ({ ...stage, cards: cards.filter((c) => c.state_id === stage.id) }))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  const closed = new Set(
    stages
      .filter(
        (s) =>
          s.lifecycle_role === "closed" || s.group === "cancelled" || (!s.lifecycle_role && s.group === "completed")
      )
      .map((s) => s.id)
  );
  const coaches = new Map<string, { name: string; cards: Card[]; waiting: number }>();
  const behind = new Map<string, Behind>();
  const film = { total: 0, reviewed: 0 };
  const priorFilm = { total: 0, reviewed: 0 };
  const filmByGroup = new Map<string, FilmStats>();
  const assigned: Card[] = [];
  let activeCount = 0;
  for (const card of cards) {
    const active = !closed.has(card.state_id);
    const timestamp = card.assigned_at ? Date.parse(card.assigned_at) : NaN;
    const inPeriod = timestamp >= start && timestamp <= end;
    if (inPeriod) assigned.push(card);
    let waiting = false;
    for (const id of card.recipient_ids) {
      const player = members.get(id);
      if (!player) continue;
      const reviewed = Boolean(card.viewed_by[id]);
      if (!reviewed && card.assigned_at) waiting = true;
      if (!card.clip_count || !card.assigned_at) continue;
      // Completion is recorded for the entire card, once per recipient.
      if (inPeriod) {
        film.total++;
        film.reviewed += Number(reviewed);
        const key = positionOf(player);
        const stats = filmByGroup.get(key) ?? { total: 0, reviewed: 0 };
        stats.total++;
        stats.reviewed += Number(reviewed);
        filmByGroup.set(key, stats);
      } else if (timestamp >= previous && timestamp < start) {
        priorFilm.total++;
        priorFilm.reviewed += Number(reviewed);
      }
      if (active && !reviewed) {
        const item: Behind = behind.get(id) ?? { player, cards: [], clips: 0, oldest: timestamp };
        item.clips += card.clip_count;
        item.cards.push(card);
        item.oldest = Math.min(item.oldest, timestamp);
        behind.set(id, item);
      }
    }
    if (active) {
      activeCount++;
      const key = card.coach_id || "unknown";
      if (!coaches.has(key)) coaches.set(key, { name: card.coach, cards: [], waiting: 0 });
      const coach = coaches.get(key)!;
      coach.cards.push(card);
      if (waiting) coach.waiting++;
    }
  }
  return {
    groups,
    players,
    requests,
    stages,
    activeCount,
    cards,
    assigned,
    film,
    priorFilm,
    filmByGroup,
    linked: players.filter(isLinked).length,
    coaches: [...coaches.entries()].sort(([, a], [, b]) => b.cards.length - a.cards.length),
    behind: [...behind.values()].sort((a, b) => b.clips - a.clips || a.oldest - b.oldest),
    activity: activityFeed(data, visiblePlayers, cards),
  };
}

export type Overview = ReturnType<typeof buildOverview>;

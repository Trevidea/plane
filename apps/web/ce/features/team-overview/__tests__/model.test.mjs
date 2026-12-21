import assert from "node:assert/strict";
import test from "node:test";
import { buildOverview, percentage } from "../model.ts";

const now = new Date(2026, 11, 9, 12);
const monday = new Date(2026, 11, 7).toISOString();
const sunday = new Date(2026, 11, 6, 23, 59).toISOString();
const today = new Date(2026, 11, 9, 8).toISOString();
const player = (id, position, status = "active") => ({
  id,
  player_name: id,
  user: id,
  position,
  status,
  created_at: monday,
});
const card = (id, extra = {}) => ({
  id,
  name: id,
  coach: "Coach",
  coach_id: "coach",
  state_id: "assigned",
  recipient_ids: ["a", "b"],
  assigned_at: monday,
  created_at: monday,
  viewed_by: { a: today },
  clip_count: 3,
  ...extra,
});
const data = {
  name: "Team",
  players: [
    player("a", "QB"),
    player("b", " rb ", "injured"),
    { ...player("c", "QB", "pending"), requested_at: sunday, user: null },
  ],
  stages: [
    { id: "closed", group: "cancelled", lifecycle_role: "closed" },
    { id: "assigned", group: "unstarted" },
  ],
  cards: [
    card("shared"),
    card("old", { assigned_at: sunday, recipient_ids: ["a"] }),
    card("closed", { state_id: "closed", assigned_at: today, recipient_ids: ["b"], viewed_by: {} }),
  ],
  changes: [{ issue_id: "closed", actor: "Coach", to_stage_name: "Closed", changed_at: today }],
};

test("shared cards count once, reviews count per recipient and closed cards leave the active backlog", () => {
  const o = buildOverview(data, "week", null, now);
  assert.equal(o.linked, 2);
  assert.equal(o.players.length, 2);
  assert.equal(o.requests.length, 1);
  assert.equal(o.activeCount, 2);
  assert.equal(o.assigned.length, 2);
  assert.deepEqual(o.film, { total: 3, reviewed: 1 });
  assert.equal(percentage(o.film), "33%");
  assert.equal(percentage(o.priorFilm), "100%");
  assert.deepEqual(
    o.behind.map((b) => [b.player.id, b.clips]),
    [["b", 3]]
  );
  assert.equal(o.coaches[0][1].waiting, 1);
  assert.deepEqual(
    o.stages.map((s) => s.cards.length),
    [2, 1]
  );
});

test("position filters keep the full group picker but isolate recipients, activity and approvals", () => {
  const o = buildOverview(data, "week", "RB", now);
  assert.equal(o.groups.size, 2);
  assert.equal(o.players.length, 1);
  assert.equal(o.requests.length, 0);
  assert.deepEqual(o.film, { total: 2, reviewed: 0 });
  assert.equal(
    o.activity.some((a) => a.actor === "a" || a.card?.id === "old"),
    false
  );
  assert.equal(
    o.activity.some((a) => a.action === "moved"),
    true
  );
  const qb = buildOverview(data, "week", "QB", now);
  assert.equal(qb.behind.length, 0);
  assert.equal(qb.requests.length, 1);
  assert.equal(qb.coaches[0][1].waiting, 0);
});

test("today and season boundaries affect assignment metrics while current outstanding work remains visible", () => {
  assert.deepEqual(
    buildOverview(data, "today", null, now).assigned.map((c) => c.id),
    ["closed"]
  );
  const season = buildOverview({ ...data, season_start: "2026-12-07", season_end: "2026-12-08" }, "season", null, now);
  assert.deepEqual(
    season.assigned.map((c) => c.id),
    ["shared"]
  );
  assert.equal(buildOverview(data, "season", null, now).assigned.length, 3);
  assert.equal(buildOverview(data, "today", null, now).behind.length, 1);
});

test("unassigned and text-only cards do not invent film reviews, and empty positions remain selectable", () => {
  const o = buildOverview(
    {
      ...data,
      players: [player("a", null)],
      cards: [
        card("draft", { assigned_at: null, recipient_ids: [] }),
        card("note", { clip_count: 0, recipient_ids: ["a"] }),
      ],
    },
    "month",
    null,
    now
  );
  assert.equal(o.assigned.length, 1);
  assert.equal(o.behind.length, 0);
  assert.equal(percentage(o.film), "—");
  assert.equal(o.groups.get("").length, 1);
});

test("an active roster identity awaiting an account claim is counted once and stays unlinked", () => {
  const o = buildOverview({ ...data, players: [{ ...player("a", "QB"), requested_at: today }] }, "week", null, now);
  assert.equal(o.players.length, 1);
  assert.equal(o.linked, 0);
  assert.equal(o.requests.length, 1);
});

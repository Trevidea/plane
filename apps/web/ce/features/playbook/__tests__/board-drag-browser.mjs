import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const { PLAYBOOK_URL, PLAYBOOK_EMAIL, PLAYBOOK_PASSWORD } = process.env;
assert(PLAYBOOK_URL && PLAYBOOK_EMAIL && PLAYBOOK_PASSWORD, "Use an isolated preview and a program staff account.");
const base = new URL(PLAYBOOK_URL);
assert.equal(base.hostname, "127.0.0.1");
const playbookPath = base.pathname.replace(/\/?$/, "/");
const trackingPath = `/api/workspaces${playbookPath}assignments/`;
const boardUrl = new URL(playbookPath.replace(/\/playbook\/$/, "/issues/?view=play-assignments"), base);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
try {
  const context = await browser.newContext({ viewport: { width: 2140, height: 980 } });
  const csrf = await context.request.get(new URL("/auth/get-csrf-token/", base).href);
  const signIn = await context.request.post(new URL("/auth/sign-in/", base).href, {
    form: { email: PLAYBOOK_EMAIL, password: PLAYBOOK_PASSWORD, csrfmiddlewaretoken: (await csrf.json()).csrf_token },
    headers: { Origin: base.origin },
    maxRedirects: 0,
  });
  assert.equal(signIn.status(), 302);
  const board = await context.request.get(new URL(`${trackingPath}board/`, base).href);
  assert(board.ok(), await board.text());
  const [first, second] = (await board.json()).results;
  assert(first && second, "The preview needs two published Play cards.");
  const cards = [
    { ...first, stage: "studied", competition_film: null },
    { ...second, stage: "shared", competition_film: null },
  ];
  const moves = [];

  const page = await context.newPage();
  await page.route(
    (url) => url.pathname === trackingPath && url.searchParams.get("status") === "drafts",
    (route) =>
      route.fulfill({
        json: {
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              id: first.id,
              play_id: first.id,
              play_name: "Drafted play example",
              title: "Drafted play example",
              due_date: null,
              selected_player_count: 1,
              selected_group_count: 0,
              updated_at: first.issue.created_at,
            },
          ],
        },
      })
  );
  await page.route(
    (url) => url.pathname === `${trackingPath}board/`,
    async (route) => {
      const counts = { shared: 0, studied: 0, practiced: 0, competition: 0, legacy_verified: 0, unavailable: 0 };
      for (const card of cards) counts[card.stage]++;
      await route.fulfill({
        json: { results: cards, counts, count: cards.length, assignment: null, next: null, previous: null },
      });
    }
  );
  await page.route(
    (url) => url.pathname.startsWith(trackingPath) && url.pathname.endsWith("/stage/"),
    async (route) => {
      const { stage } = route.request().postDataJSON();
      const path = new URL(route.request().url()).pathname;
      assert.equal(path, `${trackingPath}${first.publication_id}/cards/${first.id}/stage/`);
      assert.equal(stage, "practiced");
      moves.push(stage);
      cards[0].stage = stage;
      await route.fulfill({ json: { id: first.id, stage, competition_film: null } });
    }
  );
  await page.goto(boardUrl.href, { waitUntil: "domcontentloaded", timeout: 90_000 });
  const region = page.getByRole("region", { name: "Play assignments board" });
  const column = (stage) => region.locator(`#play-stage-${stage}`);
  const card = (id) => region.locator(`[data-coaching-card-id="${id}"]`);
  const landing = { x: 130, y: 480 };
  await column("studied").locator(`[data-coaching-card-id="${first.id}"]`).waitFor();
  assert.equal(await card(first.id).getByRole("button", { name: "Mark practiced", exact: true }).count(), 0);
  await column("drafted").getByText("Draft", { exact: true }).waitFor();
  for (const [id, label] of [
    [first.id, "Studied"],
    [second.id, "Shared"],
  ]) {
    await card(id).getByTitle("Play", { exact: true }).waitFor();
    assert.equal(await card(id).getByText(label, { exact: true }).count(), 0);
  }

  await card(second.id).dragTo(column("studied"), { sourcePosition: { x: 100, y: 60 }, targetPosition: landing });
  assert.equal(await column("shared").locator(`[data-coaching-card-id="${second.id}"]`).count(), 1);
  assert.deepEqual(moves, []);

  await card(first.id).dragTo(column("competition"), { sourcePosition: { x: 100, y: 60 }, targetPosition: landing });
  assert.equal(await column("studied").locator(`[data-coaching-card-id="${first.id}"]`).count(), 1);
  assert.deepEqual(moves, []);

  await card(first.id).dragTo(column("practiced"), { sourcePosition: { x: 100, y: 60 }, targetPosition: landing });
  const practiced = column("practiced").locator(`[data-coaching-card-id="${first.id}"]`);
  await practiced.waitFor({ timeout: 5_000 });
  assert.equal(await practiced.getByText("Practiced", { exact: true }).count(), 0);
  assert.deepEqual(moves, ["practiced"]);

  await column("practiced").locator(`[data-coaching-card-id="${first.id}"][draggable="true"]`).waitFor();
  const box = await practiced.boundingBox();
  await practiced.dragTo(column("competition"), {
    sourcePosition: { x: 20, y: box.height - 15 },
    targetPosition: landing,
  });
  const dialog = page.getByRole("dialog", { name: "Verify on competition film" });
  await dialog.getByRole("heading", { name: "Verify on competition film" }).waitFor({ timeout: 8_000 });
  assert.deepEqual(moves, ["practiced"], "Dropping into competition must not move the card before verification.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await practiced.getByRole("button", { name: "Verify on film" }).click();
  await dialog.getByRole("heading", { name: "Verify on competition film" }).waitFor();
  cards[0].stage = "studied";
  await page.route(
    (url) => url.pathname === trackingPath.replace(/assignments\/$/, "config/"),
    (route) => route.fulfill({ json: { sport: null, preset: "neutral", units: [], positions: [], labels: [] } })
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await column("studied").locator(`[data-coaching-card-id="${first.id}"]`).waitFor();
  const actions = card(first.id).getByRole("button", { name: /^Actions for / });
  await actions.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Mark practiced" }).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await practiced.waitFor();
  assert.deepEqual(moves, ["practiced", "practiced"]);
  console.log("PASS: drag, keyboard stage transitions, sport-neutral tracking, and film verification.");
} finally {
  await browser.close();
}

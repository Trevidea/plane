import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const { PLAYBOOK_URL, PLAYBOOK_EMAIL, PLAYBOOK_PASSWORD } = process.env;
assert(PLAYBOOK_URL && PLAYBOOK_EMAIL && PLAYBOOK_PASSWORD, "Use an isolated preview and a program staff account.");
const base = new URL(PLAYBOOK_URL);
assert.equal(base.hostname, "127.0.0.1");
const playbookPath = base.pathname.replace(/\/?$/, "/");
const api = `/api/workspaces${playbookPath}`;
const boardUrl = new URL(playbookPath.replace(/\/playbook\/$/, "/issues/?view=play-assignments"), base);
const detailUrl = new URL(playbookPath.replace(/\/playbook\/$/, "/pages/playbook/"), base);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const csrf = await context.request.get(new URL("/auth/get-csrf-token/", base).href);
  assert.equal(csrf.status(), 200);
  const signIn = await context.request.post(new URL("/auth/sign-in/", base).href, {
    form: { email: PLAYBOOK_EMAIL, password: PLAYBOOK_PASSWORD, csrfmiddlewaretoken: (await csrf.json()).csrf_token },
    headers: { Origin: base.origin },
    maxRedirects: 0,
  });
  assert.equal(signIn.status(), 302);
  const board = await context.request.get(new URL(`${api}assignments/board/`, base).href);
  assert(board.ok(), await board.text());
  const [card] = (await board.json()).results;
  assert(card, "The preview needs a published Play card.");

  const page = await context.newPage();
  const copyPath = `${api}cards/${card.id}/copy/`;
  const copyRequested = Promise.withResolvers();
  const release = Promise.withResolvers();
  const pauseCopy = async (route) => {
    copyRequested.resolve();
    await release.promise;
    await route.continue();
  };
  const isCopy = (url) => url.pathname === copyPath;
  const filteredBoard = new URL(boardUrl);
  filteredBoard.searchParams.set("assignment", card.publication_id);
  const back = page.getByRole("link", { name: "Back to Play assignments" });
  const loading = page.getByRole("status").filter({ hasText: "Loading published play" });

  await page.route(isCopy, pauseCopy);
  try {
    await page.goto(filteredBoard.href, { waitUntil: "domcontentloaded", timeout: 90_000 });
    const cardLink = page.locator(`[data-coaching-card-id="${card.id}"] > a`);
    await cardLink.waitFor({ timeout: 90_000 });
    await cardLink.click();
    await back.waitFor();
    await loading.waitFor();
    await page.locator('main [aria-hidden="true"].motion-safe\\:animate-pulse').waitFor();
    assert.equal(new URL(await back.getAttribute("href"), base).search, filteredBoard.search);
    // Only release the request once the document is visibly in its loading state.
    const response = page.waitForResponse((res) => isCopy(new URL(res.url())));
    await Promise.race([copyRequested.promise, response]);
    release.resolve();
    const result = await response;
    assert(result.ok(), await result.text());
    await page.getByRole("heading", { name: (await result.json()).name, exact: true }).waitFor();
    await loading.waitFor({ state: "detached" });
    await back.click();
    await page.waitForURL((url) => url.pathname === filteredBoard.pathname && url.search === filteredBoard.search);
    await cardLink.waitFor();
  } finally {
    release.resolve();
    await page.unroute(isCopy, pauseCopy);
  }

  const activeCard = page.locator(`[data-coaching-card-id="${card.id}"] > a`);
  const archiveCardId = "f8dd3d46-37c0-4a5a-9cf8-004670e68be8";
  const archiveCard = page.locator(`[data-coaching-card-id="${archiveCardId}"] > a`);
  const archiveUrl = new URL(filteredBoard);
  archiveUrl.searchParams.set("status", "archived");
  await page.route(
    (url) => url.pathname === `${api}assignments/board/` && url.searchParams.get("status") === "archived",
    async (route) => {
      assert.equal(new URL(route.request().url()).searchParams.get("assignment_id"), card.publication_id);
      await route.fulfill({
        json: {
          results: [{ ...card, id: archiveCardId, stage: "competition" }],
          counts: { shared: 0, studied: 0, practiced: 0, competition: 1, legacy_verified: 0, unavailable: 0 },
          count: 1,
          assignment: null,
          next: null,
          previous: null,
        },
      });
    }
  );
  await page.route(
    (url) => url.pathname === `${api}cards/${archiveCardId}/copy/`,
    async (route) => {
      const result = await context.request.get(new URL(copyPath, base).href);
      assert(result.ok());
      await route.fulfill({ json: await result.json() });
    }
  );
  const options = page.getByRole("button", { name: "Play assignment options" });
  const archiveOption = page.getByRole("menuitem", { name: "View archived assignments" });
  assert.equal(await page.getByRole("navigation", { name: "Assignment status" }).count(), 0);
  assert.equal(await archiveOption.count(), 0);
  assert.equal(await archiveCard.count(), 0);
  await options.click();
  await archiveOption.click();
  await page.waitForURL((url) => url.pathname === archiveUrl.pathname && url.search === archiveUrl.search);
  await archiveCard.waitFor();
  assert.equal(await activeCard.count(), 0);
  await archiveCard.click();
  await back.waitFor();
  assert.equal(new URL(await back.getAttribute("href"), base).search, archiveUrl.search);
  await back.click();
  await archiveCard.waitFor();
  await page.getByRole("link", { name: "Back to active assignments" }).click();
  await activeCard.waitFor();
  await page.waitForURL((url) => url.pathname === filteredBoard.pathname && url.search === filteredBoard.search);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(isCopy, (route) => route.fulfill({ status: 404, json: { detail: "Not found." } }));
  detailUrl.searchParams.set("copy", card.id);
  await page.goto(detailUrl.href, { waitUntil: "domcontentloaded" });
  await page.getByText("Published play unavailable.").waitFor();
  assert.equal(new URL(await back.getAttribute("href"), base).search, boardUrl.search);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await back.click();
  await page.waitForURL((url) => url.pathname === boardUrl.pathname && url.search === boardUrl.search);
  console.log(
    "PASS: active-only board, archive menu, filtered returns from both views, and mobile direct-link fallback."
  );
} finally {
  await browser.close();
}

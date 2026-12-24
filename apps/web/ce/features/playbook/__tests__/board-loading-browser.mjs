import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const { PLAYBOOK_URL, PLAYBOOK_EMAIL, PLAYBOOK_PASSWORD, PLAYBOOK_SCREENSHOT } = process.env;
assert(PLAYBOOK_URL && PLAYBOOK_EMAIL && PLAYBOOK_PASSWORD, "Use an isolated preview and a program staff account.");
const base = new URL(PLAYBOOK_URL);
assert.equal(base.hostname, "127.0.0.1");
const playbookPath = base.pathname.replace(/\/?$/, "/");
const configPath = `/api/workspaces${playbookPath}config/`;
const assignmentsPath = `/api/workspaces${playbookPath}assignments/`;
const boardUrl = new URL(playbookPath.replace(/\/playbook\/$/, "/issues/?view=play-assignments"), base);

async function checkLoading(context, viewport, testRetry) {
  const page = await context.newPage();
  await page.setViewportSize(viewport);
  const config = Promise.withResolvers();
  const board = Promise.withResolvers();
  const drafts = Promise.withResolvers();
  await page.route(
    (url) => url.pathname === configPath,
    async (route) => {
      await config.promise;
      await route.continue();
    }
  );
  await page.route(
    (url) => url.pathname === `${assignmentsPath}board/`,
    async (route) => {
      await board.promise;
      await route.continue();
    }
  );
  let draftRequests = 0;
  await page.route(
    (url) => url.pathname === assignmentsPath && url.searchParams.get("status") === "drafts",
    async (route) => {
      const attempt = ++draftRequests;
      await drafts.promise;
      if (testRetry && attempt === 1) await route.fulfill({ status: 503, json: { detail: "Drafts unavailable." } });
      else await route.continue();
    }
  );
  try {
    await page.goto(boardUrl.href, { waitUntil: "domcontentloaded", timeout: 90_000 });
    const region = page.getByRole("region", { name: "Play assignments board" });
    const stages = region.getByLabel("Play stages");
    const draft = region.getByRole("group", { name: "Drafted", exact: true });
    const shared = region.getByRole("group", { name: "Shared", exact: true });
    const placeholders = (column) => column.locator("[data-play-card-skeleton]");
    await placeholders(draft).waitFor({ timeout: 90_000 });
    await placeholders(shared).waitFor();
    assert.equal(await stages.getAttribute("aria-busy"), "true");
    const initial = await shared.evaluate((element) => element.getBoundingClientRect().width);
    assert.equal(await region.getByText("No Play cards in this stage.").count(), 0);
    assert.equal(await region.getByText("No saved assignment drafts.").count(), 0);
    if (viewport.width < 640) {
      await region.getByRole("combobox", { name: "Jump to stage" }).selectOption("shared");
      assert(await stages.evaluate((element) => element.scrollLeft > 0));
      await region.getByRole("combobox", { name: "Jump to stage" }).selectOption("drafted");
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    }
    if (PLAYBOOK_SCREENSHOT) await page.screenshot({ path: `${PLAYBOOK_SCREENSHOT}-${viewport.width}.png` });

    const configResponse = page.waitForResponse((response) => new URL(response.url()).pathname === configPath);
    config.resolve();
    assert((await configResponse).ok());
    await placeholders(shared).waitFor();
    board.resolve();
    await placeholders(shared).waitFor({ state: "detached" });
    assert.equal(await stages.getAttribute("aria-busy"), "false");
    assert.equal(await shared.evaluate((element) => element.getBoundingClientRect().width), initial);
    await placeholders(draft).waitFor();
    drafts.resolve();
    await placeholders(draft).waitFor({ state: "detached" });
    if (testRetry) {
      await draft.getByRole("button", { name: "Retry", exact: true }).click();
      await draft.getByRole("alert").waitFor({ state: "detached" });
      assert(draftRequests >= 2);
    } else {
      assert.equal(await draft.getByRole("alert").count(), 0);
    }
  } finally {
    config.resolve();
    board.resolve();
    drafts.resolve();
    await page.close();
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
try {
  const context = await browser.newContext();
  const csrf = await context.request.get(new URL("/auth/get-csrf-token/", base).href);
  assert.equal(csrf.status(), 200);
  const signIn = await context.request.post(new URL("/auth/sign-in/", base).href, {
    form: { email: PLAYBOOK_EMAIL, password: PLAYBOOK_PASSWORD, csrfmiddlewaretoken: (await csrf.json()).csrf_token },
    headers: { Origin: base.origin },
    maxRedirects: 0,
  });
  assert.equal(signIn.status(), 302);
  await checkLoading(context, { width: 1440, height: 900 }, false);
  await checkLoading(context, { width: 390, height: 844 }, true);
  console.log("PASS: configuration, board and draft skeletons, stable widths, mobile stage navigation, and retry.");
} finally {
  await browser.close();
}

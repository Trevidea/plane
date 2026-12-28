import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const { PLAYBOOK_URL, PLAYBOOK_EMAIL, PLAYBOOK_PASSWORD } = process.env;
assert(PLAYBOOK_URL && PLAYBOOK_EMAIL && PLAYBOOK_PASSWORD, "Use an isolated preview and a program staff account.");
const base = new URL(PLAYBOOK_URL);
assert.equal(base.hostname, "127.0.0.1");
const playbookPath = base.pathname.replace(/\/?$/, "/");
const api = `/api/workspaces${playbookPath}`;
const pages = new URL(playbookPath.replace(/\/playbook\/$/, "/pages/"), base);
const detail = new URL("playbook/", pages);
const isPath = (path) => (url) => url.pathname === path;
const isPages = (url) => url.pathname === pages.pathname;
const goto = (page, url) => page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 90_000 });

async function hold(page, path) {
  const release = Promise.withResolvers();
  await page.route(isPath(path), async (route) => {
    await release.promise;
    await route.continue();
  });
  return release.resolve;
}

async function expectSkeleton(scope, label) {
  const status = scope.getByRole("status").filter({ hasText: label });
  await status.waitFor({ timeout: 90_000 });
  assert(await status.evaluate((element) => element.classList.contains("sr-only")));
  await scope.locator('[aria-hidden="true"].motion-safe\\:animate-pulse').waitFor();
  return status;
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
  const listPlays = await context.request.get(new URL(`${api}plays/`, base).href);
  assert(listPlays.ok(), await listPlays.text());
  const [play] = (await listPlays.json()).results;
  assert(play, "The preview needs a saved play.");

  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  const playUrl = new URL(detail);
  playUrl.searchParams.set("play", play.id);
  const routeResponse = await context.request.get(playUrl.href, { headers: { RSC: "1" } });
  assert(routeResponse.ok(), await routeResponse.text());
  const routePayload = await routeResponse.text();
  assert.match(routePayload, /"role":"status","className":"sr-only","children":"Loading play"/);
  assert.match(routePayload, /"aria-hidden":"true","className":"motion-safe:animate-pulse"/);
  const releaseConfig = await hold(mobile, `${api}config/`);
  const releasePlay = await hold(mobile, `${api}plays/${play.id}/`);
  try {
    await goto(mobile, playUrl);
    const loading = await expectSkeleton(mobile, "Loading saved play");
    await mobile.getByRole("link", { name: "Back to Pages" }).waitFor();
    assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const request = mobile.waitForRequest((req) => new URL(req.url()).pathname === `${api}plays/${play.id}/`);
    releaseConfig();
    await request;
    await loading.waitFor();
    releasePlay();
    await mobile.getByRole("heading", { name: play.name, exact: true }).waitFor();
    await loading.waitFor({ state: "detached" });
  } finally {
    releaseConfig();
    releasePlay();
  }

  const releaseAssignment = await hold(mobile, `${api}plays/${play.id}/assignment-draft/`);
  try {
    const assign = mobile.getByRole("button", { name: "Assign play", exact: true });
    await assign.click();
    const dialog = mobile.getByRole("dialog", { name: "Create Card" });
    await expectSkeleton(dialog, "Loading assignment draft");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await assign.click();
    await expectSkeleton(dialog, "Loading assignment draft");
    releaseAssignment();
    await dialog.getByText("Assign to", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  } finally {
    releaseAssignment();
  }
  await mobile.close();

  const desktop = await context.newPage();
  await desktop.setViewportSize({ width: 1440, height: 900 });
  const releaseDraftList = await hold(desktop, `${api}drafts/`);
  try {
    await goto(desktop, pages);
    await desktop.getByRole("link", { name: "My drafts", exact: true }).click({ timeout: 90_000 });
    const list = desktop.getByRole("region", { name: "Draft plays list" });
    const loading = await expectSkeleton(list, "Loading play drafts");
    const response = desktop.waitForResponse((res) => new URL(res.url()).pathname === `${api}drafts/`);
    releaseDraftList();
    const res = await response;
    assert(res.ok(), await res.text());
    await loading.waitFor({ state: "detached" });
    const [draft] = (await res.json()).results;
    assert(draft, "The preview needs a private play draft for this coach.");

    const releaseDraft = await hold(desktop, `${api}drafts/${draft.id}/`);
    try {
      await list.locator(`a[href*="draft=${draft.id}"]`).click();
      await expectSkeleton(desktop, "Loading play draft");
      await desktop.getByRole("link", { name: "Back to Pages" }).click();
      await desktop.waitForURL(isPages);
    } finally {
      releaseDraft();
    }
  } finally {
    releaseDraftList();
  }
  console.log(
    "PASS: saved play, draft editor, My drafts, and Create Card loading states; Back and Cancel work while loading."
  );
} finally {
  await browser.close();
}

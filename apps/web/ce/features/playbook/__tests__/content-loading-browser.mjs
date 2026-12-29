import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const { PLAYBOOK_URL, PLAYBOOK_EMAIL, PLAYBOOK_PASSWORD, PLAYBOOK_API_URL } = process.env;
assert(PLAYBOOK_URL && PLAYBOOK_EMAIL && PLAYBOOK_PASSWORD, "Use an isolated preview and a program staff account.");
const base = new URL(PLAYBOOK_URL);
const api = new URL(PLAYBOOK_API_URL || base.origin);
const project = base.pathname.replace(/\/pages\/playbook\/?$/, "");
const projectApi = `/api/workspaces${project}`;
const draftId = "00000000-0000-4000-8000-000000000001";
const packageId = "00000000-0000-4000-8000-000000000002";
const pageId = "00000000-0000-4000-8000-000000000003";
const film = { package_id: packageId, artifact_id: "loading-clip.mp4" };
const detail = (query) => new URL(`?${query}`, base).href;
const pathMatch = (path) => (url) => url.pathname === path;

async function hold(page, path, json) {
  const gate = Promise.withResolvers();
  await page.route(pathMatch(path), async (route) => {
    await gate.promise;
    if (json !== undefined) await route.fulfill({ json });
    else await route.continue();
  });
  return gate.resolve;
}

async function expectSkeleton(scope, label) {
  const status = scope.getByRole("status").filter({ hasText: label });
  await status.waitFor({ state: "attached", timeout: 90_000 });
  assert(await status.locator(".sr-only").filter({ hasText: label }).count());
  const block = scope.locator('[aria-hidden="true"] .bg-custom-background-80').first();
  await block.waitFor();
  const bounds = await block.boundingBox();
  assert(bounds.width > 0 && bounds.height > 0);
  return status;
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
const gates = [];
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const csrf = await context.request.get(new URL("/auth/get-csrf-token/", api).href);
  assert(csrf.ok());
  const signIn = await context.request.post(new URL("/auth/sign-in/", api).href, {
    form: { email: PLAYBOOK_EMAIL, password: PLAYBOOK_PASSWORD, csrfmiddlewaretoken: (await csrf.json()).csrf_token },
    headers: { Origin: base.origin },
    maxRedirects: 0,
  });
  assert.equal(signIn.status(), 302);
  const page = await context.newPage();
  const draft = {
    id: draftId,
    name: "Loading fixture",
    revision: 1,
    updated_at: new Date().toISOString(),
    content: { basics: { name: "Loading fixture" }, film: [film] },
    has_diagram: false,
    illustrated_steps: [],
  };
  await page.route(pathMatch(`${projectApi}/playbook/drafts/${draftId}/`), (route) => route.fulfill({ json: draft }));
  const releaseManifest = await hold(page, `${projectApi}/media-library/`, { id: packageId });
  const releaseClips = await hold(page, `${projectApi}/media-library/packages/${packageId}/artifacts/`, []);
  const releaseTitle = await hold(
    page,
    `${projectApi}/media-library/packages/${packageId}/artifacts/${film.artifact_id}/`,
    [{ name: film.artifact_id, title: "Selected fixture clip" }]
  );
  gates.push(releaseManifest, releaseClips, releaseTitle);
  await page.goto(detail(`draft=${draftId}`), { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.getByLabel("Play form step", { exact: true }).selectOption("5", { timeout: 90_000 });
  const clips = await expectSkeleton(page, "Loading clips…");
  const selected = page.getByRole("list", { name: "Selected clips" });
  const title = await expectSkeleton(selected, "Loading clip…");
  releaseTitle();
  await selected.getByText("Selected fixture clip", { exact: true }).waitFor();
  await title.waitFor({ state: "detached" });
  const listRequested = page.waitForRequest((req) =>
    new URL(req.url()).pathname.endsWith(`/packages/${packageId}/artifacts/`)
  );
  releaseManifest();
  await listRequested;
  await clips.waitFor();
  releaseClips();
  await page.getByText("No matching clips.", { exact: true }).waitFor();
  await clips.waitFor({ state: "detached" });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  console.log("PASS: film and selected title loading skeletons on a narrow viewport.");
  await page.close();

  const assignmentPage = await context.newPage();
  await assignmentPage.setViewportSize({ width: 1440, height: 900 });
  const plays = await context.request.get(new URL(`${projectApi}/playbook/plays/`, api).href);
  assert(plays.ok());
  const [play] = (await plays.json()).results;
  assert(play, "The preview needs a saved play.");
  const releaseRoster = await hold(assignmentPage, `${projectApi}/roster/`);
  const releaseGroups = await hold(assignmentPage, `${projectApi}/roster/groups/`);
  gates.push(releaseRoster, releaseGroups);
  await assignmentPage.goto(detail(`play=${play.id}&action=assign`), {
    waitUntil: "domcontentloaded",
    timeout: 90_000,
  });
  const dialog = assignmentPage.getByRole("dialog", { name: "Create Card" });
  await dialog.getByText("Player", { exact: true }).click({ timeout: 90_000 });
  const roster = await expectSkeleton(
    dialog.locator("section").filter({ hasText: "Player Name" }).last(),
    "Loading roster players…"
  );
  assert(await dialog.getByRole("button", { name: "Show roster players" }).isDisabled());
  releaseRoster();
  await roster.waitFor({ state: "detached" });
  await dialog.getByText("Group", { exact: true }).click();
  const groups = await expectSkeleton(dialog, "Loading groups…");
  releaseGroups();
  await groups.waitFor({ state: "detached" });
  console.log("PASS: roster and group loading skeletons on a desktop viewport.");
  await assignmentPage.close();

  const normalPage = await context.newPage();
  const releasePage = Promise.withResolvers();
  gates.push(releasePage.resolve);
  await normalPage.route(pathMatch(`${projectApi}/pages/${pageId}/`), async (route) => {
    await releasePage.promise;
    await route.fulfill({ status: 404, json: {} });
  });
  await normalPage.goto(new URL(`${project}/pages/${pageId}/`, base).href, {
    waitUntil: "domcontentloaded",
    timeout: 90_000,
  });
  const document = await expectSkeleton(normalPage, "Loading page…");
  releasePage.resolve();
  await normalPage.getByRole("heading", { name: "Page not found" }).waitFor();
  await document.waitFor({ state: "detached" });
  console.log(
    "PASS: film, selected clip title, roster, groups, and regular page skeletons resolve to content or errors."
  );
} finally {
  gates.forEach((release) => release());
  await browser.close();
}

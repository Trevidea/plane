import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { PLAYBOOK_URL, PLAYBOOK_EMAIL, PLAYBOOK_PASSWORD, PLAYBOOK_SCREENSHOT, PLAYBOOK_TEST_PLAYER } = process.env;
const testPublishing = process.env.PLAYBOOK_TEST_PUBLISH === "1";
const testFilm = process.env.PLAYBOOK_TEST_FILM;
assert(PLAYBOOK_URL && PLAYBOOK_EMAIL && PLAYBOOK_PASSWORD, "Use an isolated Playbook preview and assigned coach.");
assert(!testPublishing || PLAYBOOK_TEST_PLAYER, "Publishing requires a synthetic test player.");
const base = new URL(PLAYBOOK_URL);
assert(!testFilm || (testPublishing && base.hostname === "127.0.0.1"), "Use a loopback preview for synthetic film.");
const revisedTitle = "Horns Flare revised browser check";
const api = `/api/workspaces${base.pathname}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, headless: true });
let page;

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const csrf = await context.request.get(new URL("/auth/get-csrf-token/", base).href);
  assert.equal(csrf.status(), 200);
  const { csrf_token } = await csrf.json();
  const signIn = await context.request.post(new URL("/auth/sign-in/", base).href, {
    form: { email: PLAYBOOK_EMAIL, password: PLAYBOOK_PASSWORD, csrfmiddlewaretoken: csrf_token },
    headers: { Origin: base.origin },
    maxRedirects: 0,
  });
  assert.equal(signIn.status(), 302);
  const config = await context.request.get(new URL(`${api}config/`, base).href);
  assert.equal(config.status(), 200, await config.text());
  assert.equal((await config.json()).preset, "basketball", "Use a Basketball Program for this fixture.");

  page = await context.newPage();
  await page.goto(PLAYBOOK_URL);
  await page.getByRole("heading", { name: "Playbook", exact: true }).waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: "New play" }).click();
  await page.getByLabel("Play name").fill("Horns Flare browser check");
  await page.getByRole("combobox", { name: "Unit", exact: true }).selectOption("offense");
  await page.getByRole("combobox", { name: "Category", exact: true }).selectOption("Sets");
  await page.getByText("Draft saved", { exact: true }).waitFor();

  await page.reload();
  await page.getByLabel("Play name").waitFor();
  assert.equal(await page.getByLabel("Play name").inputValue(), "Horns Flare browser check");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const diagram = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 144;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 240, 144);
    ctx.strokeStyle = "#253746";
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, 216, 120);
    ctx.strokeRect(88, 12, 64, 60);
    ctx.beginPath();
    ctx.arc(120, 72, 32, 0, Math.PI);
    ctx.stroke();
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Choose image").setInputFiles({
    name: "court.png",
    mimeType: "image/png",
    buffer: Buffer.from(diagram, "base64"),
  });
  await page.getByRole("button", { name: "Use diagram" }).click();
  await page.getByAltText("Saved play diagram").waitFor();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Job for 5").fill("Catch at the elbow");
  const positions = page.getByRole("checkbox", { name: "Not in this play" });
  for (let index = 0; index < 4; index += 1) await positions.nth(index).check();
  await page.getByRole("button", { name: "4 Steps and counters" }).click();
  await page.getByRole("button", { name: "Add sequence step" }).click();
  await page.getByLabel("Sequence step 1", { exact: true }).fill("Enter from the wing");
  await page.getByText("Step diagram (optional)", { exact: true }).click();
  await page.getByLabel("Choose image").setInputFiles({
    name: "entry.png",
    mimeType: "image/png",
    buffer: Buffer.from(diagram, "base64"),
  });
  await page.getByRole("button", { name: "Use diagram" }).click();
  await page.getByAltText("Saved play diagram").waitFor();
  await page.getByRole("button", { name: "7 Review" }).click();
  await page.getByRole("button", { name: "Create and assign", exact: true }).click();
  await page.waitForURL(/\?play=/, { timeout: 15_000 });
  const composer = page.getByRole("dialog", { name: "Create Card" });
  const composerTitle = composer.getByRole("heading", { name: "Create Card" });
  await composerTitle.waitFor();
  assert.equal(await composer.getByLabel("Title").inputValue(), "Horns Flare browser check");
  await composer.getByAltText("Attached play diagram").waitFor();
  if (testFilm) {
    await composer.getByRole("button", { name: "Browse Media Library" }).click();
    await composer.getByLabel("Search Media Library clips").fill(testFilm);
    const option = composer
      .getByRole("listitem")
      .filter({ hasText: testFilm })
      .filter({
        has: page.getByRole("button", { name: "Add", exact: true }),
      });
    await option.getByRole("button", { name: "Add", exact: true }).click();
    const candidate = composer
      .getByRole("list", { name: "Available film" })
      .getByRole("listitem")
      .filter({ hasText: testFilm });
    const approve = candidate.getByRole("button", { name: "Approve sharing" });
    const include = candidate.getByRole("button", { name: "Include", exact: true });
    await approve.or(include).waitFor();
    if (await approve.isVisible()) {
      await approve.click();
      await candidate.getByLabel("Approval reference").fill("Synthetic browser test video");
      await candidate.getByRole("checkbox", { name: /I confirm this version/ }).check();
      await candidate.getByRole("button", { name: "Record approval" }).click();
    } else {
      await include.click();
    }
    await composer.getByRole("list", { name: "Included film" }).getByText(testFilm, { exact: true }).waitFor();
  }
  if (PLAYBOOK_TEST_PLAYER) {
    await composer.getByRole("button", { name: "Show roster players" }).click();
    await composer.getByLabel("Search roster players").fill(PLAYBOOK_TEST_PLAYER);
    await composer.getByRole("checkbox", { name: new RegExp(PLAYBOOK_TEST_PLAYER) }).check();
    await composer.getByRole("button", { name: "Hide roster players" }).click();
    await composer.getByRole("button", { name: "Preview recipients" }).click();
    await composer.getByText(`1 card for ${PLAYBOOK_TEST_PLAYER}`, { exact: true }).waitFor();
  }
  const savedNote = "Private assignment draft kept after closing the dialog.";
  await composer.getByLabel("Coaching note (optional)").fill(savedNote);
  await composer.getByLabel("Due date (optional)").fill("2027-01-09");
  await composer.getByRole("button", { name: "Save draft", exact: true }).click();
  await composer.getByText("Draft saved", { exact: true }).waitFor();
  await composer.getByRole("button", { name: "Cancel" }).click();
  await composerTitle.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Horns Flare browser check", exact: true }).waitFor();
  await page.getByRole("button", { name: "Assign play" }).click();
  await composerTitle.waitFor();
  assert.equal(await composer.getByLabel("Coaching note (optional)").inputValue(), savedNote);
  assert.equal(await composer.getByLabel("Due date (optional)").inputValue(), "2027-01-09");
  if (testFilm) {
    await composer.getByRole("list", { name: "Included film" }).getByText(testFilm, { exact: true }).waitFor();
  }
  let publishedCard;
  if (testPublishing) {
    await composer.getByRole("button", { name: "Preview recipients" }).click();
    const result = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/publish/"));
    await composer.getByRole("button", { name: "Publish 1 card" }).click();
    const response = await result;
    assert.equal(response.status(), 201, await response.text());
    const body = await response.json();
    assert.equal(body.created_count, 1);
    publishedCard = body.card_ids[0];
    const playId = new URL(page.url()).searchParams.get("play");
    const removedDraft = await context.request.get(new URL(`${api}plays/${playId}/assignment-draft/`, base).href);
    assert.deepEqual(await removedDraft.json(), { id: null, revision: 0, content: null });
  } else {
    await composer.getByRole("button", { name: "Cancel" }).click();
  }
  await composerTitle.waitFor({ state: "hidden" });
  await page.getByText("Catch at the elbow", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" and pivot");

  await page.getByLabel("Play name").fill(revisedTitle);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("heading", { name: revisedTitle, exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: revisedTitle, exact: true }).waitFor();
  await page.getByText("Catch at the elbow and pivot", { exact: true }).waitFor();
  const savedDiagram = page.locator('img[src*="/diagram/"]').first();
  await savedDiagram.waitFor();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('img[src*="/diagram/"]')).some((image) => image.naturalWidth > 0)
  );
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('img[src*="/diagram/?step="]')).some((image) => image.naturalWidth > 0)
  );
  assert(await page.getByRole("button", { name: "Save changes" }).isDisabled());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("header").getByRole("link", { name: "Playbook", exact: true }).click();
  await page.getByRole("heading", { name: "Playbook", exact: true }).waitFor();
  await page
    .getByRole("link", { name: new RegExp(revisedTitle) })
    .first()
    .waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  if (PLAYBOOK_SCREENSHOT) await page.screenshot({ path: PLAYBOOK_SCREENSHOT });
  if (publishedCard) {
    await page.goto(new URL(`?copy=${publishedCard}`, base).href);
    await page.getByRole("heading", { name: "Horns Flare browser check", exact: true }).waitFor();
    await page.getByText("Catch at the elbow", { exact: true }).waitFor();
    await page.waitForFunction(() => {
      const images = Array.from(document.querySelectorAll('img[src*="/copy/images/"]'));
      return images.length === 2 && images.every((image) => image.naturalWidth > 0);
    });
    assert(
      await page
        .locator(".table-wrapper")
        .evaluateAll(
          (tables) => tables.length > 0 && tables.every((table) => table.scrollWidth <= table.clientWidth + 1)
        )
    );
    if (testFilm) {
      const video = page.locator("video").filter({ visible: true });
      await video.waitFor();
      assert.equal(await video.getAttribute("aria-label"), testFilm);
      await video.evaluate(async (element) => {
        element.muted = true;
        await element.play();
      });
      await page.waitForFunction(() => {
        const element = document.querySelector("video");
        return element?.videoWidth > 0 && element.currentTime > 0.15;
      });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    }
    if (PLAYBOOK_SCREENSHOT) await page.screenshot({ path: PLAYBOOK_SCREENSHOT });
  }
  console.log("PASS: draft resume, diagram uploads, assignment draft restore, Page editing and mobile browsing.");
  if (testFilm) console.log("PASS: approved clip selection, draft persistence and published MP4 playback.");
} catch (error) {
  if (page && PLAYBOOK_SCREENSHOT) await page.screenshot({ path: PLAYBOOK_SCREENSHOT });
  throw error;
} finally {
  await browser.close();
}

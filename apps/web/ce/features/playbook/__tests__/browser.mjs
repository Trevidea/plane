import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { PLAYBOOK_URL, PLAYBOOK_EMAIL, PLAYBOOK_PASSWORD, PLAYBOOK_SCREENSHOT, PLAYBOOK_TEST_PLAYER } = process.env;
const testPublishing = process.env.PLAYBOOK_TEST_PUBLISH === "1";
const testFilm = process.env.PLAYBOOK_TEST_FILM;
const testAcknowledgment = process.env.PLAYBOOK_TEST_PLAYER_EMAIL && process.env.PLAYBOOK_TEST_PLAYER_PASSWORD;
const draftScreenshots = process.env.PLAYBOOK_DRAFT_SCREENSHOT_PREFIX;
assert(
  PLAYBOOK_URL && PLAYBOOK_EMAIL && PLAYBOOK_PASSWORD,
  "Use an isolated Playbook preview and Program staff account."
);
assert(!testPublishing || PLAYBOOK_TEST_PLAYER, "Publishing requires a synthetic test player.");
const base = new URL(PLAYBOOK_URL);
const pagesUrl = new URL(base.pathname.replace(/\/playbook\/?$/, "/pages/"), base);
assert(!testFilm || (testPublishing && base.hostname === "127.0.0.1"), "Use a loopback preview for synthetic film.");
const revisedTitle = "Horns Flare revised browser check";
const api = `/api/workspaces${base.pathname}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, headless: true });
let page;

async function checkControlContrast(page) {
  const input = page.getByLabel("Play name", { exact: true });
  const colors = (locator) =>
    locator.evaluate((element) => {
      const { backgroundColor, borderTopWidth, color } = getComputedStyle(element);
      return { backgroundColor, borderTopWidth, color };
    });
  const field = await colors(input);
  const primary = await colors(page.getByRole("button", { name: "Next", exact: true }));
  const secondary = await colors(page.getByRole("button", { name: "Back to Pages" }));
  const theme = await page.getByRole("heading", { name: "New play", exact: true }).evaluate((element) => {
    const styles = getComputedStyle(element.closest("header").parentElement);
    return {
      surface: styles.backgroundColor,
      subtle: `rgb(${styles.getPropertyValue("--color-background-90").trim()})`,
      primary: `rgb(${styles.getPropertyValue("--color-primary-100").trim()})`,
    };
  });
  assert.equal(field.backgroundColor, theme.subtle);
  assert.equal(secondary.backgroundColor, theme.surface);
  assert.equal(primary.backgroundColor, theme.primary);
  for (const control of [field, primary, secondary]) assert.equal(control.borderTopWidth, "0px");
  const ratios = await page.evaluate(
    ({ field, primary, secondary, surface }) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d");
      const luminance = (color) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), (channel) => {
          const s = channel / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = (one, two) => {
        const a = luminance(one);
        const b = luminance(two);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      return [
        contrast(field.backgroundColor, surface),
        contrast(field.backgroundColor, secondary.backgroundColor),
        ...[field, primary, secondary].map(({ color, backgroundColor }) => contrast(color, backgroundColor)),
      ];
    },
    { field, primary, secondary, surface: theme.surface }
  );
  const [fieldSurface, buttonSurface, ...textContrast] = ratios;
  assert(fieldSurface >= 1.05 && fieldSurface <= 1.17 && buttonSurface >= 1.05, `Control fills: ${ratios.join(", ")}`);
  assert(
    textContrast.every((ratio) => ratio >= 4.5),
    `Control labels: ${textContrast.join(", ")}`
  );
  assert.notEqual(secondary.backgroundColor, primary.backgroundColor);
  await input.focus();
  assert.equal(await input.evaluate((element) => getComputedStyle(element).outlineStyle), "solid");
  await input.blur();
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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
  await page.goto(PLAYBOOK_URL, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForURL((url) => url.pathname === pagesUrl.pathname, { timeout: 90_000 });
  const newPlay = page.getByRole("button", { name: "New play", exact: true });
  const addPage = newPlay.locator("..").getByRole("button", { name: "Add page", exact: true });
  await newPlay.waitFor({ timeout: 90_000 });
  await page.getByRole("link", { name: "Library", exact: true }).waitFor();
  assert(await addPage.isVisible());
  assert.equal(await page.getByRole("link", { name: "Playbook", exact: true }).count(), 0);

  await addPage.click();
  await page.waitForURL((url) => /^\/[^/]+\/projects\/[^/]+\/pages\/[\da-f-]{36}\/?$/.test(url.pathname));
  const ordinaryPagePath = new URL(page.url()).pathname.replace(/\/$/, "");
  const ordinaryPage = page.getByRole("region", { name: "Pages list" }).locator(`a[href^="${ordinaryPagePath}"]`);
  await page.goto(pagesUrl.href, { waitUntil: "domcontentloaded" });
  await ordinaryPage.waitFor();
  if (draftScreenshots) {
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.locator('html[data-theme="dark"]').waitFor({ state: "attached" });
    await page.screenshot({ path: `${draftScreenshots}-library-dark.png` });
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await newPlay.click();
  const review = page.getByRole("button", { name: "7 Review" });
  const blockers = page.getByRole("group", { name: "Required before creating a play" });
  const createAndAssign = page.getByRole("button", { name: "Create and assign", exact: true });
  const focused = (locator) => locator.and(page.locator(":focus")).waitFor({ state: "attached" });
  await review.click();
  assert.equal(await page.getByRole("button", { name: "Create page", exact: true }).count(), 0);
  assert(await createAndAssign.isDisabled());
  await createAndAssign.locator("..").hover();
  await page.getByRole("tooltip").filter({ hasText: "Complete the required fields above." }).waitFor();
  await blockers.getByRole("button", { name: "Choose a unit." }).waitFor();
  await blockers.getByRole("button", { name: /Add a diagram/ }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Fix required fields" }).count(), 0);
  const nameIssue = blockers.getByRole("button", { name: "Enter a play name." });
  await nameIssue.focus();
  await focused(nameIssue);
  await nameIssue.press("Enter");
  await focused(page.getByLabel("Play name", { exact: true }));
  await page.getByLabel("Play name").fill("Horns Flare browser check");
  await page.getByRole("combobox", { name: "Unit", exact: true }).selectOption("offense");
  await review.click();
  await blockers.getByRole("button", { name: "Choose a category for the selected unit." }).click();
  await focused(page.getByRole("combobox", { name: "Category", exact: true }));
  await page.getByRole("combobox", { name: "Category", exact: true }).selectOption("Sets");
  await page.getByText("Draft saved", { exact: true }).waitFor();
  const sidePreview = page.getByRole("complementary", { name: /play preview|diagram preview/i });
  assert.equal(await sidePreview.count(), 0);
  assert.equal(
    await page.getByRole("progressbar", { name: "Required sections complete" }).getAttribute("aria-valuenow"),
    "1"
  );
  await page.getByRole("heading", { name: "Basics", exact: true }).focus();
  await checkControlContrast(page);
  if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-desktop.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator('html[data-theme="dark"]').waitFor({ state: "attached", timeout: 5000 });
  await checkControlContrast(page);
  if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-controls-dark.png` });
  await page.emulateMedia({ colorScheme: "light" });

  const draftId = new URL(page.url()).searchParams.get("draft");
  await page.getByRole("button", { name: "Back to Pages" }).click();
  await page.getByRole("link", { name: "My drafts", exact: true }).click();
  const draftList = page.getByRole("region", { name: "Draft plays list" });
  await draftList.locator(`a[href$="?draft=${draftId}"]`).filter({ hasText: "Horns Flare browser check" }).click();
  assert.equal(await page.getByLabel("Play name").inputValue(), "Horns Flare browser check");

  await page.reload();
  await page.getByLabel("Play name").waitFor();
  assert.equal(await page.getByLabel("Play name").inputValue(), "Horns Flare browser check");
  await review.click();
  await blockers.getByRole("button", { name: /Add a diagram/ }).click();
  await focused(page.getByLabel("Choose image", { exact: true }));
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
  const dataTransfer = await page.evaluateHandle((base64) => {
    const payload = new DataTransfer();
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    payload.items.add(new File([bytes], "court.png", { type: "image/png" }));
    return payload;
  }, diagram);
  const upload = page.getByRole("group", { name: "Diagram upload" });
  await upload.dispatchEvent("dragover", { dataTransfer });
  await upload.getByText("Drop image here").waitFor();
  await upload.dispatchEvent("drop", { dataTransfer });
  await dataTransfer.dispose();
  await page.getByAltText("Diagram to crop").waitFor();
  const cropSelection = page.locator(".ReactCrop__crop-selection");
  const corner = cropSelection.locator(".ReactCrop__drag-handle.ord-nw");
  const resetCrop = page.getByRole("button", { name: "Reset crop" });
  await corner.waitFor();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Discard diagram changes?" })
    .getByRole("button", { name: "Keep editing" })
    .click();
  await corner.waitFor();
  const original = await cropSelection.boundingBox();
  const dragCorner = async () => {
    const { x, y, width, height } = await corner.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + 36, y + height / 2 + 24, { steps: 6 });
    await page.mouse.up();
    assert((await cropSelection.boundingBox()).width < original.width);
  };
  await dragCorner();
  await resetCrop.click();
  assert.equal((await cropSelection.boundingBox()).width, original.width);
  await dragCorner();
  await page.getByRole("button", { name: "Use diagram" }).click();
  const diagramEditor = page.getByRole("region", { name: "Diagram", exact: true });
  const savedDiagramImage = diagramEditor.getByAltText("Saved play diagram");
  await savedDiagramImage.waitFor();
  await savedDiagramImage.evaluate((image) => image.decode());
  assert((await savedDiagramImage.evaluate((image) => image.naturalWidth)) < 240);
  const desktopEditor = await diagramEditor.boundingBox();
  await page.setViewportSize({ width: 2560, height: 1440 });
  const rail = await page.getByRole("navigation", { name: "Play form steps" }).boundingBox();
  const editor = await diagramEditor.boundingBox();
  const caption = await diagramEditor.getByLabel("Caption (optional)", { exact: true }).boundingBox();
  const next = page.getByRole("button", { name: "Next", exact: true });
  const footerLeft = await next.evaluate((button) => button.closest("footer").getBoundingClientRect().left);
  const nextBox = await next.boundingBox();
  assert(rail.x - footerLeft <= 32, "The step rail should start at the workspace edge.");
  assert(editor.width <= 1089 && editor.width >= desktopEditor.width, "The form should grow up to its readable width.");
  assert.equal(await sidePreview.count(), 0);
  assert(Math.abs(caption.x + caption.width - nextBox.x - nextBox.width) < 2, "Actions must align with the form.");
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    "The expanded layout must not overflow horizontally."
  );
  if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-wide.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  const stepPicker = page.getByRole("combobox", { name: "Play form step" });
  await stepPicker.selectOption("6");
  await page.waitForFunction(() => {
    const header = Array.from(document.querySelectorAll("header h1")).find(
      (heading) => heading.textContent === "New play"
    );
    return header?.closest("header").offsetWidth >= window.innerWidth - 20;
  });
  assert(await createAndAssign.isDisabled());
  const jobIssue = blockers.getByRole("button", { name: /a job or mark it Not in this play/ });
  await jobIssue.waitFor();
  assert.equal(await blockers.getByRole("button", { name: /Add a diagram/ }).count(), 0);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-validation-mobile.png` });
  await jobIssue.click();
  await focused(page.getByRole("textbox", { name: "Job for 1", exact: true }));
  await stepPicker.selectOption("6");
  await page.getByRole("button", { name: "Edit Basics", exact: true }).click();
  assert.equal(await page.getByLabel("Play name").inputValue(), "Horns Flare browser check");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-mobile.png` });
  await stepPicker.selectOption("1");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const positions = page.getByRole("checkbox", { name: "Not in this play" });
  for (let index = 0; index < 5; index += 1) await positions.nth(index).check();
  await review.click();
  await createAndAssign.locator("..").hover();
  await page.getByRole("tooltip").filter({ hasText: "Include at least one position in the play." }).waitFor();
  await blockers.getByRole("button", { name: "Include at least one position in the play." }).click();
  await focused(positions.first());
  await positions.nth(4).uncheck();
  await page.getByLabel("Job for 5").fill("Catch at the elbow");
  await page.getByRole("button", { name: "4 Steps and counters" }).click();
  const addStep = page.getByRole("button", { name: "Add sequence step" });
  const background = (locator) => locator.evaluate((element) => getComputedStyle(element).backgroundColor);
  assert.equal(await background(addStep), await background(next));
  await addStep.click();
  await page.getByLabel("Sequence step 1", { exact: true }).fill("Enter from the wing");
  await page.getByText("Step diagram (optional)", { exact: true }).click();
  await page.getByLabel("Choose image").setInputFiles({
    name: "entry.png",
    mimeType: "image/png",
    buffer: Buffer.from(diagram, "base64"),
  });
  await page.getByRole("button", { name: "Use diagram" }).click();
  await page.getByAltText("Saved play diagram").waitFor();
  await page.getByRole("button", { name: "5 Coaching points" }).click();
  await page.getByRole("button", { name: "Add coaching point", exact: true }).click();
  await page.getByLabel("Coaching point 1", { exact: true }).fill("Time the cut with the pass.");
  await page.getByRole("button", { name: "Add situation", exact: true }).click();
  await page.getByLabel("Use it when 1", { exact: true }).fill("After a timeout.");
  await page.getByRole("button", { name: "7 Review" }).click();
  await page.getByText("Enter from the wing", { exact: true }).waitFor();
  await page.getByText("Catch at the elbow", { exact: true }).waitFor();
  await page.getByText("Time the cut with the pass.", { exact: true }).waitFor();
  await page
    .getByRole("region", { name: "Review", exact: true })
    .getByAltText("Play diagram", { exact: true })
    .waitFor();
  assert.equal(await sidePreview.count(), 0);
  assert.equal(await blockers.count(), 0);
  assert(await createAndAssign.isEnabled());
  if (draftScreenshots) {
    await page.screenshot({ path: `${draftScreenshots}-review.png` });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.locator('html[data-theme="dark"]').waitFor({ state: "attached", timeout: 5000 });
    await page.waitForFunction(() => {
      const title = Array.from(document.querySelectorAll("h2")).find((heading) => heading.textContent === "Review");
      const rgb = title && getComputedStyle(title).color.match(/\d+/g)?.slice(0, 3).map(Number);
      return Boolean(rgb?.every((channel) => channel >= 170));
    });
    await page.screenshot({ path: `${draftScreenshots}-dark.png` });
    await page.emulateMedia({ colorScheme: "light" });
  }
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
  const assignmentTitle = "Study for Friday";
  await composer.getByLabel("Title").fill(assignmentTitle);
  await composer.getByLabel("Coaching note (optional)").fill(savedNote);
  const dueDate = composer.getByLabel("Due date (optional)");
  const minimumDueDate = await dueDate.getAttribute("min");
  assert.match(minimumDueDate, /^\d{4}-\d{2}-\d{2}$/);
  const yesterday = new Date(Date.parse(minimumDueDate) - 86_400_000).toISOString().slice(0, 10);
  await dueDate.fill(yesterday);
  await composer.getByText("Due date must be today or later.", { exact: true }).waitFor();
  assert(await composer.getByRole("button", { name: "Save draft", exact: true }).isDisabled());
  assert(await composer.getByRole("button", { name: /^(Preview recipients|Publish 1 card)$/ }).isDisabled());
  await dueDate.fill(minimumDueDate);
  await composer.getByRole("button", { name: "Save draft", exact: true }).click();
  await composer.getByText("Draft saved", { exact: true }).waitFor();
  await composer.getByLabel("Coaching note (optional)").fill("An unsaved edit");
  await composer.getByText("Unsaved changes", { exact: true }).waitFor();
  assert.equal(await composer.getByText("Draft saved", { exact: true }).count(), 0);
  await composer.getByRole("button", { name: "Cancel" }).click();
  await page
    .getByRole("dialog", { name: "Close without saving?" })
    .getByRole("button", { name: "Keep editing" })
    .click();
  assert.equal(await composer.getByLabel("Coaching note (optional)").inputValue(), "An unsaved edit");
  await composer.getByLabel("Coaching note (optional)").fill(savedNote);
  await composer.getByRole("button", { name: "Cancel" }).click();
  await composerTitle.waitFor({ state: "hidden" });
  await page.waitForURL((url) => url.searchParams.has("play") && !url.searchParams.has("action"));
  await page.getByRole("heading", { name: "Horns Flare browser check", exact: true }).waitFor();
  await page.getByRole("link", { name: "View assignments", exact: true }).click();
  const assignmentBoard = page.getByRole("region", { name: "Play assignments board" });
  const drafted = assignmentBoard.getByRole("group", { name: "Drafted", exact: true });
  const draftLink = drafted.getByRole("link", { name: /Horns Flare/ });
  await draftLink.waitFor();
  const draftFrame = await drafted.getByRole("article").getAttribute("class");
  await draftLink.getByText("Horns Flare browser check", { exact: true }).waitFor();
  await draftLink.getByText("Playbook", { exact: true }).waitFor();
  await draftLink.getByText("Draft", { exact: true }).waitFor();
  await draftLink.getByText(`Assignment: ${assignmentTitle}`, { exact: true }).waitFor();
  await draftLink.getByText(/Due /).waitFor();
  if (PLAYBOOK_TEST_PLAYER) await draftLink.getByText("1 player selected", { exact: true }).waitFor();
  assert.equal(await assignmentBoard.getByRole("group").first().getAttribute("id"), "play-stage-drafted");
  assert.equal(await draftLink.getAttribute("draggable"), "false");
  assert.equal(await drafted.locator("[data-play-stage-drop]").count(), 0);
  await draftLink.click();
  await composerTitle.waitFor();
  assert.equal(await composer.getByLabel("Coaching note (optional)").inputValue(), savedNote);
  assert.equal(await composer.getByLabel("Due date (optional)").inputValue(), minimumDueDate);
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
    await page.waitForURL((url) => url.searchParams.get("play") === playId && !url.searchParams.has("action"));
    const savedPlayUrl = page.url();
    await page.getByRole("link", { name: "View assignment", exact: true }).click();
    await page.waitForURL((url) => url.searchParams.get("assignment") === body.publication_id);
    const board = page.getByRole("region", { name: "Play assignments board" });
    await board.getByRole("heading", { name: assignmentTitle, exact: true }).waitFor();
    const shared = board.getByRole("group", { name: "Shared", exact: true });
    const playerRow = board.locator(`[data-coaching-card-id="${publishedCard}"]`);
    await shared.locator(`[data-coaching-card-id="${publishedCard}"]`).waitFor();
    assert.equal(await playerRow.getAttribute("class"), draftFrame);
    const playerLink = playerRow.getByRole("link").first();
    await playerLink.getByText(new RegExp(PLAYBOOK_TEST_PLAYER)).waitFor();
    assert.equal(await playerLink.getByText("Shared", { exact: true }).count(), 0);
    await playerLink.getByText("1 recipient", { exact: true }).waitFor();
    await playerLink.getByText(/Delivered/).waitFor();
    assert.equal(await drafted.count(), 0);
    assert.equal(await board.locator("[data-coaching-card-id]").count(), 1);
    if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-assignment-desktop.png` });
    if (testAcknowledgment) {
      const player = await browser.newContext();
      const csrfUrl = new URL("/auth/get-csrf-token/", base).href;
      const token = (await (await player.request.get(csrfUrl)).json()).csrf_token;
      const playerLogin = await player.request.post(new URL("/auth/sign-in/", base).href, {
        form: {
          email: process.env.PLAYBOOK_TEST_PLAYER_EMAIL,
          password: process.env.PLAYBOOK_TEST_PLAYER_PASSWORD,
          csrfmiddlewaretoken: token,
        },
        headers: { Origin: base.origin },
        maxRedirects: 0,
      });
      assert.equal(playerLogin.status(), 302);
      const playerToken = (await (await player.request.get(csrfUrl)).json()).csrf_token;
      const reviewUrl = new URL(
        api.replace(/\/playbook\/$/, `/coaching-cards/${publishedCard}/review-complete/`),
        base
      );
      const acknowledged = await player.request.post(reviewUrl.href, {
        headers: { Origin: base.origin, "X-CSRFToken": playerToken },
        data: {},
      });
      assert.equal(acknowledged.status(), 200, await acknowledged.text());
      await player.close();
      await page.reload();
      await board
        .getByRole("group", { name: "Studied", exact: true })
        .locator(`[data-coaching-card-id="${publishedCard}"]`)
        .waitFor();
      assert.equal(await playerRow.getByRole("button", { name: "Mark practiced", exact: true }).count(), 0);
      await playerRow.getByRole("link").first().dragTo(board.locator('[data-play-stage-drop="practiced"]'));
      await board
        .getByRole("group", { name: "Practiced", exact: true })
        .locator(`[data-coaching-card-id="${publishedCard}"]`)
        .waitFor();
      if (testFilm) {
        await playerRow.getByRole("button", { name: "Verify on film" }).click();
        const verify = page.getByRole("dialog", { name: "Verify on competition film" });
        await verify.getByLabel("Search Media Library clips").fill(testFilm);
        await verify
          .getByRole("listitem")
          .filter({ hasText: testFilm })
          .getByRole("button", { name: "Select" })
          .click();
        await verify.getByRole("button", { name: "Confirm use in competition" }).click();
        await board
          .getByRole("group", { name: "Ran in game", exact: true })
          .locator(`[data-coaching-card-id="${publishedCard}"]`)
          .waitFor();
        await playerRow.getByRole("link", { name: testFilm }).waitFor();
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const trackingNav = page.getByRole("navigation", { name: "Work items views" });
    await trackingNav.getByRole("link", { name: "Play assignments", exact: true }).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    assert(await board.getByLabel("Play stages").evaluate((element) => element.scrollWidth > element.clientWidth));
    await board.getByRole("combobox", { name: "Jump to stage" }).selectOption("competition");
    assert(await board.getByLabel("Play stages").evaluate((element) => element.scrollLeft > 0));
    if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-assignment-mobile.png` });
    await page.getByRole("link", { name: "Show all cards", exact: true }).click();
    await page.waitForURL((url) => !url.searchParams.has("assignment"));
    await playerRow.waitFor();
    await board.getByRole("group", { name: "Drafted", exact: true }).waitFor();
    assert.equal(
      await board.getByRole("group", { name: "Drafted", exact: true }).locator(`a[href*="play=${playId}&"]`).count(),
      0
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(savedPlayUrl);
    await page.getByRole("heading", { name: "Horns Flare browser check", exact: true }).waitFor();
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
  assert((await savedDiagram.boundingBox()).width > 600, "The main diagram should be large before manual resizing.");
  assert(
    await page
      .locator(".table-wrapper")
      .evaluateAll((wrappers) =>
        wrappers.every((wrapper) => wrapper.querySelector("table").clientWidth >= wrapper.clientWidth - 26)
      ),
    "Play tables should use the document width."
  );
  assert(await page.getByRole("button", { name: "Save changes" }).isDisabled());
  const revisedPlayId = new URL(page.url()).searchParams.get("play");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("header").getByRole("link", { name: "Pages", exact: true }).click();
  const savedList = page.getByRole("region", { name: "Pages list" });
  const savedPlay = savedList.locator(`a[href$="?play=${revisedPlayId}"]`);
  await savedPlay.waitFor();
  assert.match(await savedPlay.innerText(), new RegExp(revisedTitle));
  assert(await savedPlay.getByText("Play", { exact: true }).isVisible());
  assert(await ordinaryPage.isVisible());
  await page.getByRole("button", { name: "Search pages", exact: true }).click();
  const searchBox = page.getByRole("searchbox", { name: "Search pages" });
  assert(await searchBox.evaluate((element) => document.activeElement === element));
  await searchBox.fill("zz-no-such-play-zz");
  await page.getByText("No matching pages or plays", { exact: true }).waitFor();
  await searchBox.fill(revisedTitle);
  await savedPlay.waitFor();
  assert.equal(await ordinaryPage.count(), 0);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-library-mobile.png` });
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  const searchButton = page.getByRole("button", { name: "Search pages", exact: true });
  await searchButton.waitFor();
  await ordinaryPage.waitFor();

  const playActions = savedPlay.locator("../..").getByRole("button", { name: `Actions for ${revisedTitle}` });
  await playActions.click();
  const copyLink = page.getByRole("menuitem", { name: "Copy link", exact: true });
  const editPlay = page.getByRole("menuitem", { name: "Edit", exact: true });
  const assignPlay = page.getByRole("menuitem", { name: "Assign play", exact: true });
  await copyLink.waitFor();
  assert(await editPlay.isVisible());
  assert(await assignPlay.isVisible());
  assert.equal(await page.getByRole("menuitem", { name: /make (public|private)/i }).count(), 0);
  if (draftScreenshots) await page.screenshot({ path: `${draftScreenshots}-row-actions.png` });
  const canonicalPlayUrl = new URL(await savedPlay.getAttribute("href"), base).href;
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base.origin });
  await copyLink.click();
  await page.getByText("Play link copied to clipboard.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), canonicalPlayUrl);

  await playActions.click();
  await assignPlay.click();
  await composerTitle.waitFor();
  await composer.getByRole("button", { name: "Cancel" }).click();
  await page.waitForURL((url) => url.searchParams.get("play") === revisedPlayId && !url.searchParams.has("action"));
  await composerTitle.waitFor({ state: "hidden" });
  await page.locator("header").getByRole("link", { name: "Pages", exact: true }).click();
  await playActions.click();
  await editPlay.click();
  await page.waitForURL((url) => url.searchParams.get("action") === "edit");
  await page.getByRole("heading", { name: revisedTitle, exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.closest("label")?.textContent.trim() === "Play name");
  await page.goto(new URL(`?play=${revisedPlayId}`, base).href);
  await page.waitForURL((url) => url.pathname.includes("/pages/playbook"));
  await page.getByRole("heading", { name: revisedTitle, exact: true }).waitFor();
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
      const clip = page.getByRole("region", { name: "Film clips" }).getByRole("button", { name: `Play ${testFilm}` });
      await clip.click();
      const player = page.getByRole("dialog", { name: testFilm });
      const video = player.locator("video");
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
      await page.keyboard.press("Escape");
      await player.waitFor({ state: "hidden" });
      assert(await clip.evaluate((button) => button === document.activeElement));
    }
    if (PLAYBOOK_SCREENSHOT) await page.screenshot({ path: PLAYBOOK_SCREENSHOT });
  }
  console.log(
    "PASS: New play validation and field focus, Pages library, play row actions, clipboard, legacy links, private drafts, assignments, editing and mobile browsing."
  );
  if (testPublishing)
    console.log("PASS: exact Play assignment link, tracking detail, mobile layout and Drafted column.");
  if (testPublishing && testAcknowledgment && testFilm)
    console.log("PASS: player acknowledgment, coach practice confirmation and competition-film verification.");
  if (testFilm) console.log("PASS: approved clip selection, draft persistence and published MP4 playback.");
} catch (error) {
  if (page && PLAYBOOK_SCREENSHOT) await page.screenshot({ path: PLAYBOOK_SCREENSHOT });
  throw error;
} finally {
  await browser.close();
}

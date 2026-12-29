import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const { PLAYBOOK_URL, PLAYBOOK_EMAIL, PLAYBOOK_PASSWORD, PLAYBOOK_API_URL } = process.env;
assert(PLAYBOOK_URL && PLAYBOOK_EMAIL && PLAYBOOK_PASSWORD, "Use an isolated preview and a program staff account.");
const base = new URL(PLAYBOOK_URL);
const api = new URL(PLAYBOOK_API_URL || base.origin);
const path = `/api/workspaces${base.pathname.replace(/\/pages\/playbook\/?$/, "/playbook/")}`;
const pagesPath = base.pathname.replace(/playbook\/?$/, "");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const csrf = await context.request.get(new URL("/auth/get-csrf-token/", api).href);
  assert(csrf.ok());
  const login = await context.request.post(new URL("/auth/sign-in/", api).href, {
    form: { email: PLAYBOOK_EMAIL, password: PLAYBOOK_PASSWORD, csrfmiddlewaretoken: (await csrf.json()).csrf_token },
    headers: { Origin: base.origin },
    maxRedirects: 0,
  });
  assert.equal(login.status(), 302);
  const list = await context.request.get(new URL(`${path}plays/`, api).href);
  assert(list.ok());
  const [summary] = (await list.json()).results;
  assert(summary, "The preview needs a saved play.");
  const playPath = `${path}plays/${summary.id}/`;
  const response = await context.request.get(new URL(playPath, api).href);
  assert(response.ok());
  let saved = await response.json();
  const originalName = saved.name;
  assert(saved.can_edit);
  let failSave = true;
  let saves = 0;

  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(error.message));
  await page.route(
    (url) => url.pathname === playPath,
    (route) => {
      if (route.request().method() === "PATCH") {
        saves++;
        if (failSave) return route.fulfill({ status: 400, json: { detail: "Fixture save rejected." } });
        const body = route.request().postDataJSON();
        assert.equal(body.expected_revision, saved.revision);
        saved = { ...saved, name: body.name, editor_html: body.description_html, revision: saved.revision + 1 };
      }
      return route.fulfill({ json: saved });
    }
  );
  const playUrl = new URL(`?play=${summary.id}`, base).href;
  const name = page.getByLabel("Play name", { exact: true });
  const back = page.locator("header").getByRole("link", { name: "Pages", exact: true });
  const assignments = page.getByRole("link", { name: "View assignments", exact: true });
  const modal = page.getByRole("dialog", { name: "Unsaved changes" });
  const modalTitle = modal.getByRole("heading", { name: "Unsaved changes" });
  const checkAppearance = async (theme, screenshot) => {
    await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
    const panel = modalTitle.locator("..").locator("..");
    const backdrop = modal.locator("div.fixed.inset-0").first();
    await panel.evaluate(async (element) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.all(
        element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {}))
      );
    });
    const bounds = await panel.boundingBox();
    const viewport = page.viewportSize();
    assert(bounds.y >= 16 && bounds.y <= 130, "The modal must open near the top of the viewport.");
    assert(Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) < 12, "The modal must be centered horizontally.");
    const contrast = await panel.evaluate((element) => {
      const luminance = (color) => {
        const [r, g, b] = color
          .match(/[\d.]+/g)
          .slice(0, 3)
          .map((value) => {
            const channel = Number(value) / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const background = getComputedStyle(element).backgroundColor;
      return [...element.querySelectorAll("p, button")]
        .filter((node) => !node.disabled)
        .map((node) => {
          const style = getComputedStyle(node);
          const fill = style.backgroundColor === "rgba(0, 0, 0, 0)" ? background : style.backgroundColor;
          const a = luminance(style.color);
          const b = luminance(fill);
          return {
            label: node.textContent,
            color: style.color,
            fill,
            ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          };
        });
    });
    assert(
      contrast.every(({ ratio }) => ratio >= 4.5),
      `${theme} contrast: ${JSON.stringify(contrast)}`
    );
    const backdropColor = await backdrop.evaluate((element) => getComputedStyle(element).backgroundColor);
    assert(Number(backdropColor.match(/[\d.]+/g).at(3)) >= 0.55, "The backdrop must dim the editor.");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (process.env.PLAYBOOK_SCREENSHOT_PREFIX && screenshot)
      await page.screenshot({ path: `${process.env.PLAYBOOK_SCREENSHOT_PREFIX}-${screenshot}.png` });
  };
  const native = [];
  page.on("dialog", async (dialog) => {
    native.push(dialog.type());
    await dialog.dismiss();
  });
  const openPlay = async () => {
    await page.goto(playUrl, { waitUntil: "domcontentloaded", timeout: 90_000 });
    try {
      await name.waitFor({ timeout: 30_000 });
      await page.locator('[contenteditable="true"]').first().waitFor({ timeout: 30_000 });
    } catch (error) {
      throw new Error(`Play editor did not load: ${await page.locator("body").innerText()}`, { cause: error });
    }
  };

  await openPlay();
  await name.fill("Unsaved fixture title");
  await back.click();
  await modalTitle.waitFor();
  await checkAppearance("dark", "dark-desktop");
  await checkAppearance("light", "light-desktop");
  await modal.getByRole("button", { name: "Keep editing" }).click();
  await modalTitle.waitFor({ state: "hidden" });
  assert.equal(await name.inputValue(), "Unsaved fixture title");
  assert.equal(saves, 0);
  await page.getByLabel("Main sidebar", { exact: true }).getByRole("link", { name: "Home", exact: true }).click();
  await modalTitle.waitFor();
  await modal.getByRole("button", { name: "Keep editing" }).click();
  await modalTitle.waitFor({ state: "hidden" });
  await back.click();
  await modalTitle.waitFor();
  await modal.getByRole("button", { name: "Discard changes" }).click();
  await page.waitForURL((url) => url.pathname === pagesPath);
  assert.equal(saves, 0);
  assert.deepEqual(native, []);
  console.log("PASS: in-app navigation, keep editing and discard do not trigger native dialogs.");

  await openPlay();
  assert.equal(await name.inputValue(), originalName);
  const body = page.locator('[contenteditable="true"]').first();
  await body.locator("h2, h3, p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" Saved body fixture");
  await body
    .getByText(/Saved body fixture/)
    .first()
    .waitFor();
  assert(await page.getByRole("button", { name: "Save changes" }).isEnabled());
  await name.fill("Saved from confirmation");
  await assignments.click();
  await modalTitle.waitFor();
  await modal.getByRole("button", { name: "Save and leave" }).click();
  await modal.getByRole("alert").filter({ hasText: "Fixture save rejected." }).waitFor();
  assert.equal(await name.inputValue(), "Saved from confirmation");
  assert.match(await body.innerText(), /Saved body fixture/);
  assert.equal(page.url(), playUrl);
  failSave = false;
  await modal.getByRole("button", { name: "Save and leave" }).click();
  await page.waitForURL((url) => url.searchParams.get("view") === "play-assignments");
  assert.equal(saved.name, "Saved from confirmation");
  assert.match(saved.editor_html, /Saved body fixture/);
  assert.equal(saves, 2);
  assert.deepEqual(native, []);
  console.log(
    "PASS: rejected saves keep the editor open; successful saves preserve the title and body before leaving."
  );

  // Enter through the Pages list so browser Back is a same-document history traversal.
  await page.goto(new URL(pagesPath, base).href, { waitUntil: "domcontentloaded", timeout: 90_000 });
  const savedRow = page.getByRole("region", { name: "Pages list" }).locator(`a[href*="play=${summary.id}"]`);
  await savedRow.waitFor({ timeout: 90_000 });
  const historyEntry = () => page.evaluate(() => ({ key: window.navigation.currentEntry.key, length: history.length }));
  const pagesEntry = await historyEntry();
  await savedRow.click();
  await name.waitFor({ timeout: 90_000 });
  const playEntry = await historyEntry();
  assert.notEqual(playEntry.key, pagesEntry.key);
  const backWithModal = async () => {
    const traversal = page.goBack({ timeout: 2_000 }).catch(() => null);
    await modalTitle.waitFor();
    await traversal;
    assert.equal(page.url(), playUrl);
    assert.deepEqual(await historyEntry(), playEntry);
  };
  const persistedName = saved.name;
  await name.fill("Unsaved browser Back fixture");
  await backWithModal();
  await modal.getByRole("button", { name: "Keep editing" }).click();
  await modalTitle.waitFor({ state: "hidden" });
  assert.equal(await name.inputValue(), "Unsaved browser Back fixture");
  await backWithModal();
  await modal.getByRole("button", { name: "Discard changes" }).click();
  await page.waitForURL((url) => url.pathname === pagesPath);
  assert.equal((await historyEntry()).key, pagesEntry.key);
  assert.equal((await historyEntry()).length, playEntry.length);
  assert.equal(saves, 2);
  await page.goForward();
  await name.waitFor();
  assert.equal(await name.inputValue(), persistedName);
  assert.deepEqual(await historyEntry(), playEntry);

  await name.fill("Saved with browser Back");
  await backWithModal();
  await modal.getByRole("button", { name: "Save and leave" }).click();
  await page.waitForURL((url) => url.pathname === pagesPath);
  assert.equal((await historyEntry()).key, pagesEntry.key);
  assert.equal((await historyEntry()).length, playEntry.length);
  assert.equal(saved.name, "Saved with browser Back");
  assert.equal(saves, 3);
  assert.deepEqual(native, []);
  await page.goForward();
  await name.waitFor();
  await page.goBack();
  await page.waitForURL((url) => url.pathname === pagesPath);
  assert.equal((await historyEntry()).key, pagesEntry.key);
  console.log(
    "PASS: browser Back supports all three actions, preserves history, and leaves clean plays without a prompt."
  );

  await openPlay();
  await page.setViewportSize({ width: 390, height: 844 });
  await name.fill(" ");
  await back.click();
  await modalTitle.waitFor();
  await checkAppearance("dark", "dark-mobile");
  assert(await modal.getByRole("button", { name: "Save and leave" }).isDisabled());
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await modal.getByRole("alert").filter({ hasText: "Enter a play name before saving." }).waitFor();
  await page.keyboard.press("Escape");
  await modalTitle.waitFor({ state: "hidden" });
  assert.equal(await name.inputValue(), " ");

  // An actual unload must still use the browser's native protection.
  await name.click();
  const unload = page.waitForEvent("dialog", { predicate: (dialog) => dialog.type() === "beforeunload" });
  const reload = page.reload({ timeout: 10_000 }).catch(() => undefined);
  await unload;
  await reload;
  assert.deepEqual(native, ["beforeunload"]);
  assert.equal(await name.inputValue(), " ");
  await back.click();
  await modal.getByRole("button", { name: "Discard changes" }).click();
  await page.waitForURL((url) => url.pathname === pagesPath);
  assert.deepEqual(native, ["beforeunload"]);
  console.log("PASS: keep editing, discard, failed save, save and leave, invalid name, and native unload protection.");
} finally {
  await browser.close();
}

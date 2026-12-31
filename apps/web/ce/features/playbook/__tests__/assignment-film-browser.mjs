import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { build } = require(process.env.ESBUILD_MODULE || "esbuild");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = fileURLToPath(new URL("../../../../", import.meta.url));
const fixtures = {
  "@plane/propel/toast": "export const TOAST_TYPE = {SUCCESS:'success'}; export const setToast = () => {};",
  "@plane/ui": `export {ModalCore} from '../../packages/ui/src/modals/modal-core';
    export {EModalPosition, EModalWidth} from '../../packages/ui/src/modals/constants';
    export {Button} from '../../packages/ui/src/button/button';
    export {CustomMenu} from '../../packages/ui/src/dropdowns/custom-menu';
    export const Loader = {Item:()=> <div/>};`,
  "@/hooks/store/use-project": "export const useProject = () => ({getProjectById: () => ({sport:'Basketball'})});",
  "@/hooks/store/use-project-state": "export const useProjectState = () => ({fetchProjectStates: async () => {}});",
  "@/hooks/store/user": "export const useUser = () => ({data:{user_timezone:'UTC'}});",
  "@/services/roster.service":
    "export class RosterService { async getRoster(){return [{id:'player',user:'user',status:'active',player_name:'Demo Player'}];} }",
  "next/link": "export default (props) => <a {...props}/>;",
  "./use-playbook-config": "export const usePlaybookConfig = () => ({data:{sport:'Basketball'}});",
  "./use-card-roster-groups": `export const useCardRosterGroups = () => ({
    groups:[{id:'offense',name:'Offense',playerCount:2,assignment:{roster_group_id:'offense'}}]
  });`,
  "./create-card-roster-picker": `export const CreateCardRosterPicker = ({players,onChange}) =>
    <button type="button" onClick={()=>onChange([players[0].id])}>Select demo player</button>;`,
  "./create-card-preview": "export const CardClipThumbnail = () => null; export const CreateCardPreview = () => null;",
  "./create-card-context-fields": "export const CreateCardContextFields = () => null;",
  "./create-card-group-picker": `export const CreateCardGroupPicker = ({onChange,disabled}) =>
    <button type="button" disabled={disabled} onClick={()=>onChange(['offense'])}>Select offense group</button>;`,
  "./create-card-scroll-area": "export const CreateCardScrollArea = () => null;",
  "./media-fields": "export const FilmField = () => null;",
};

const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
      import {PlayAssignment} from './ce/features/playbook/play-assignment';
      import {useNavigationConfirmation} from './core/hooks/use-navigation-confirmation';
      const address={workspaceSlug:'school',projectId:'project'};
      const film_cards = [['eligible','Approved drill',true],['uncleared','Coach-only drill',true],['missing','Missing clip',false]].map(([artifact_id,title,available])=>({package_id:'practice',artifact_id,title,available}));
      const play={id:'play',name:'Demo play',revision:1,film:film_cards.filter((clip)=>clip.available),film_cards};
      function App(){const [open,setOpen]=useState(false);const [left,setLeft]=useState(false);
      const confirmation=useNavigationConfirmation(!left);
      return <><button onClick={()=>setOpen(true)}>Assign play</button>
      <a href="?leave" onClick={(e)=>{e.preventDefault();setLeft(true)}}>Other page</a>{left && <p>Link followed</p>}
      {confirmation}{open && <PlayAssignment address={address} play={play} onClose={()=>setOpen(false)}/>}</>;}
      createRoot(document.getElementById('root')).render(<App/>);`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env": '{"NODE_ENV":"production"}' },
  tsconfig: join(root, "tsconfig.json"),
  plugins: [
    {
      name: "assignment-fixtures",
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path }) =>
          Object.hasOwn(fixtures, path) ? { path, namespace: "assignment-fixture" } : undefined
        );
        builder.onLoad({ filter: /.*/, namespace: "assignment-fixture" }, ({ path }) => ({
          contents: fixtures[path],
          resolveDir: root,
          loader: "tsx",
        }));
      },
    },
  ],
});
const stylesheet = process.env.PLAYBOOK_STYLESHEET && readFileSync(process.env.PLAYBOOK_STYLESHEET);
const server = createServer((request, response) => {
  if (request.url === "/bundle.js") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(bundle.outputFiles[0].contents);
  } else if (request.url === "/styles.css" && stylesheet) {
    response.setHeader("Content-Type", "text/css");
    response.end(stylesheet);
  } else {
    response.setHeader("Content-Type", "text/html");
    response.end(
      `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1">${stylesheet ? '<link rel="stylesheet" href="/styles.css">' : ""}<div id="root"></div><script src="/bundle.js"></script>`
    );
  }
});
let browser;
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome" });
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 840 } });
    const errors = [];
    const nativeDialogs = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", async (dialog) => {
      nativeDialogs.push(dialog.type());
      await dialog.dismiss();
    });
    let approved = true;
    let approvalRequests = 0;
    let revocations = 0;
    let discards = 0;
    let groupPreviewRequests = 0;
    let groupPublishRequests = 0;
    let singlePublishRequests = 0;
    let draft = { id: null, revision: 0, content: null };
    const approval = { id: "approval", package_id: "practice", artifact_id: "eligible", title: "Approved drill" };
    await page.route("**/auth/get-csrf-token/", (route) => route.fulfill({ json: { csrf_token: "synthetic" } }));
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname.endsWith("/assignment-draft/")) {
        if (request.method() === "PUT") draft = { id: "draft", revision: 1, content: request.postDataJSON().content };
        if (request.method() === "DELETE") {
          discards++;
          draft = { id: null, revision: 0, content: null };
          return route.fulfill({ status: 204 });
        }
        return route.fulfill({ json: draft });
      }
      if (pathname.endsWith("/film-approvals/status/")) {
        const results = request.postDataJSON().items.map((item) => ({
          ...item,
          id: item.artifact_id === "eligible" && approved ? approval.id : null,
          state:
            item.artifact_id === "missing"
              ? "unavailable"
              : item.artifact_id === "eligible" && approved
                ? "approved"
                : "unapproved",
        }));
        return route.fulfill({ json: { results, can_approve: true } });
      }
      if (pathname.endsWith("/revoke/")) {
        revocations++;
        approved = false;
        return route.fulfill({ status: 204 });
      }
      if (pathname.endsWith("/film-approvals/") && request.method() === "POST") {
        approvalRequests++;
        assert.equal(request.postDataJSON().confirms_player_sharing, true);
        assert.equal(request.postDataJSON().approval_reference, "Demo rights record");
        if (approvalRequests === 1) {
          return route.fulfill({
            status: 400,
            json: { detail: "This clip changed. Verify the permission record again." },
          });
        }
        approved = true;
        return route.fulfill({ status: 201, json: approval });
      }
      if (pathname.endsWith("/film-approvals/"))
        return route.fulfill({ json: { results: [{ ...approval, available: approved }] } });
      if (pathname.endsWith("/recipient-preview/")) {
        if (request.postDataJSON().recipient_groups.length) {
          groupPreviewRequests++;
          if (groupPreviewRequests === 1) {
            return route.fulfill({ status: 503, json: { detail: "Could not check group recipients." } });
          }
          const recipients = [{ id: "player", name: "Demo Player" }];
          if (!groupPublishRequests) recipients.push({ id: "second-player", name: "Second Player" });
          return route.fulfill({
            json: { card_count: recipients.length, recipients, recipient_version: `group-${recipients.length}` },
          });
        }
        return route.fulfill({
          json: { card_count: 1, recipients: [{ id: "player", name: "Demo Player" }], recipient_version: "preview" },
        });
      }
      if (pathname.endsWith("/publish/")) {
        const payload = request.postDataJSON();
        if (payload.recipient_groups.length) {
          groupPublishRequests++;
          assert.deepEqual(payload.recipient_groups, [{ roster_group_id: "offense" }]);
          if (groupPublishRequests === 1) {
            assert.equal(payload.recipient_version, "group-2");
            assert.deepEqual(payload.preview_player_ids, ["player", "second-player"]);
            return route.fulfill({ status: 409, json: { detail: "Eligible recipients changed." } });
          }
          assert.equal(groupPublishRequests, 2);
          assert.equal(payload.recipient_version, "group-1");
          assert.deepEqual(payload.preview_player_ids, ["player"]);
          return route.fulfill({ status: 201, json: { publication_id: "publication", card_ids: ["card"] } });
        }
        singlePublishRequests++;
        assert.equal(approved, false);
        assert.deepEqual(payload.film_approval_ids, [approval.id]);
        assert.deepEqual(payload.preview_player_ids, ["player"]);
        assert.equal(payload.recipient_version, "preview");
        return route.fulfill({
          status: 400,
          json: { film_approval_ids: "A selected clip changed or lost approval. Refresh the film selection." },
        });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const open = page.getByRole("button", { name: "Assign play", exact: true });
    const composer = page.getByRole("dialog", { name: "Create Card" });
    const films = composer.getByRole("list", { name: "Film clips" });
    const clip = films.getByRole("listitem").filter({ hasText: "Approved drill" });
    const close = composer.getByRole("button", { name: "Cancel", exact: true });
    await open.click();
    await clip.getByText("Included", { exact: true }).waitFor();
    assert.equal(await clip.count(), 1);
    await films.getByText("Unavailable for sharing", { exact: true }).waitFor();
    await films.getByText("Needs approval", { exact: true }).waitFor();
    await close.click();
    await composer.waitFor({ state: "hidden" });
    approved = false;
    await open.click();
    await composer.getByText("0 included · 2 need approval", { exact: true }).waitFor();
    const review = clip.getByRole("button", { name: "Review sharing for Approved drill" });
    const approvalDialog = page.getByRole("dialog", { name: "Approve player sharing" });
    const reference = approvalDialog.getByLabel("Approval reference");
    const confirm = approvalDialog.getByRole("checkbox");
    const approve = approvalDialog.getByRole("button", { name: "Approve and include" });
    await review.click();
    await approvalDialog.getByText("Approved drill", { exact: true }).waitFor();
    await approvalDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await approvalDialog.waitFor({ state: "hidden" });
    assert.equal(approvalRequests, 0);
    await review.click();
    if (stylesheet) {
      const panel = approvalDialog.getByRole("heading").locator("../..");
      await panel.waitFor();
      const bounds = await panel.boundingBox();
      assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y >= 0);
      assert(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
    }
    if (process.env.PLAYBOOK_SCREENSHOT_PREFIX) {
      await approvalDialog.getByRole("heading").waitFor();
      await page.screenshot({
        path: `${process.env.PLAYBOOK_SCREENSHOT_PREFIX}-approval-${width}.png`,
        animations: "disabled",
      });
    }
    await approve.click();
    assert.equal(await reference.getAttribute("aria-invalid"), "true");
    assert.equal(await confirm.getAttribute("aria-invalid"), "true");
    assert(await reference.evaluate((input) => input === document.activeElement));
    assert.equal(approvalRequests, 0);
    await reference.fill(" Demo rights record ");
    await approve.click();
    assert(await confirm.evaluate((input) => input === document.activeElement));
    assert.equal(approvalRequests, 0);
    await confirm.check();
    await approve.click();
    await approvalDialog
      .getByRole("alert")
      .getByText("This clip changed. Verify the permission record again.")
      .waitFor();
    assert.equal(await reference.inputValue(), " Demo rights record ");
    assert(await confirm.isChecked());
    await approve.click();
    await approvalDialog.waitFor({ state: "hidden" });
    await clip.getByText("Included", { exact: true }).waitFor();
    assert.equal(await clip.count(), 1);
    assert.equal(approvalRequests, 2);
    if (process.env.PLAYBOOK_SCREENSHOT_PREFIX) {
      await page.screenshot({
        path: `${process.env.PLAYBOOK_SCREENSHOT_PREFIX}-included-${width}.png`,
        animations: "disabled",
      });
    }
    const openRevoke = async () => {
      await clip.getByRole("button", { name: "Actions for Approved drill" }).click();
      await page.getByRole("menuitem", { name: "Revoke approval" }).click();
    };
    await openRevoke();
    const revokeDialog = page.getByRole("dialog", { name: "Revoke film approval?" });
    await revokeDialog.getByRole("button", { name: "Cancel" }).click();
    await revokeDialog.waitFor({ state: "hidden" });
    assert.equal(revocations, 0);
    await openRevoke();
    await revokeDialog.getByRole("button", { name: "Revoke approval" }).click();
    await composer.getByText("0 included · 2 need approval", { exact: true }).waitFor();
    assert.equal(revocations, 1);
    const note = composer.getByLabel("Coaching note (optional)");
    await note.fill("Unsaved note");
    await close.click();
    const closeDialog = page.getByRole("dialog", { name: "Close without saving?" });
    await closeDialog.getByRole("button", { name: "Keep editing" }).click();
    assert.equal(await note.inputValue(), "Unsaved note");
    await close.click();
    await closeDialog.getByRole("button", { name: "Close without saving", exact: true }).click();
    await composer.waitFor({ state: "hidden" });
    approved = true;
    await open.click();
    await clip.getByText("Included", { exact: true }).waitFor();
    assert(await composer.getByRole("button", { name: "Assign play", exact: true }).isDisabled());
    await composer.getByRole("button", { name: "Select demo player" }).click();
    const assignOne = composer.getByRole("button", { name: "Assign to 1 player", exact: true });
    await assignOne.waitFor();
    assert.equal(singlePublishRequests, 0);
    approved = false;
    await assignOne.click();
    await composer
      .getByRole("alert")
      .getByText("A selected clip changed or lost approval. Refresh the film selection.")
      .waitFor();
    await clip.getByText("No longer approved for sharing").waitFor();
    assert.equal(await clip.count(), 1);
    await clip.getByRole("button", { name: "Remove Approved drill" }).click();
    await composer.getByRole("button", { name: "Save draft" }).click();
    await composer.getByText("Draft saved", { exact: true }).waitFor();
    assert.deepEqual(draft.content.film_approval_ids, []);
    await close.click();
    await composer.waitFor({ state: "hidden" });
    approved = true;
    await open.click();
    await composer.getByText(/^0 included/).waitFor();
    await clip.getByText("Not included", { exact: true }).waitFor();
    await composer.getByRole("button", { name: "Discard draft" }).click();
    const discardDialog = page.getByRole("dialog", { name: "Discard assignment draft?" });
    await discardDialog.getByRole("button", { name: "Cancel" }).click();
    await discardDialog.waitFor({ state: "hidden" });
    assert.equal(discards, 0);
    await composer.getByRole("button", { name: "Discard draft" }).click();
    const discarded = page.waitForResponse(
      (response) => response.url().endsWith("/assignment-draft/") && response.request().method() === "DELETE"
    );
    await discardDialog.getByRole("button", { name: "Discard draft" }).click();
    assert.equal((await discarded).status(), 204);
    await discardDialog.waitFor({ state: "hidden" });
    await composer.waitFor({ state: "hidden" });
    assert.equal(discards, 1);
    await open.click();
    await composer.getByRole("radio", { name: "Group", exact: true }).press("Space");
    await composer.getByRole("button", { name: "Select offense group" }).click();
    await composer.getByRole("alert").getByText("Could not check group recipients.").waitFor();
    assert(await composer.getByRole("button", { name: "Assign play", exact: true }).isDisabled());
    await composer.getByRole("button", { name: "Retry", exact: true }).click();
    const assignGroup = composer.getByRole("button", { name: "Assign to 2 players", exact: true });
    await assignGroup.waitFor();
    const recipientList = composer.getByRole("list", { name: "Assignment recipients" });
    assert(!(await recipientList.isVisible()));
    await composer.getByText("View recipients (2)", { exact: true }).click();
    await recipientList.getByText("Second Player", { exact: true }).waitFor();
    assert.equal(groupPublishRequests, 0);
    await assignGroup.click();
    await composer
      .getByRole("alert")
      .getByText("Recipients changed. Review the updated list before assigning.")
      .waitFor();
    await recipientList.getByText("Demo Player", { exact: true }).waitFor();
    assert.equal(await recipientList.getByRole("listitem").count(), 1);
    assert.equal(groupPublishRequests, 1);
    if (process.env.PLAYBOOK_SCREENSHOT_PREFIX) {
      await page.screenshot({
        path: `${process.env.PLAYBOOK_SCREENSHOT_PREFIX}-recipients-${width}.png`,
        animations: "disabled",
      });
    }
    const groupPublished = page.waitForResponse((response) => response.url().endsWith("/publish/"));
    await assignOne.click();
    assert.equal((await groupPublished).status(), 201);
    await composer.waitFor({ state: "hidden" });
    assert.equal(groupPublishRequests, 2);
    await open.click();
    await note.fill("Unsaved before refresh");
    await page.reload();
    await composer.waitFor({ state: "hidden" });
    const link = page.getByRole("link", { name: "Other page" });
    const leaveDialog = page.getByRole("dialog", { name: "Leave this page?" });
    await link.click();
    await leaveDialog.getByRole("button", { name: "Stay here" }).click();
    await leaveDialog.waitFor({ state: "hidden" });
    assert.equal(await page.getByText("Link followed").count(), 0);
    await link.click();
    await leaveDialog.getByRole("button", { name: "Leave page" }).click();
    await page.getByText("Link followed").waitFor();
    assert.deepEqual(nativeDialogs, []);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Recipient, film, draft, reload, and navigation checks passed at ${width}px without native dialogs`);
  }
} finally {
  if (browser) await browser.close();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
}

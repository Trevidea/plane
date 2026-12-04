// Component browser test with fixture registration data; no real enrollment or accounts.
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const repo = path.resolve(web, "../..");
const require = createRequire(path.join(web, "package.json"));
const { build } = require(process.env.ESBUILD_PACKAGE_PATH || "esbuild");
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE_PATH || "playwright");
const temp = await mkdtemp(path.join(tmpdir(), "qr-registration-browser-"));
const ui = path.join(temp, "ui.tsx");
const fixture = path.join(temp, "fixture.tsx");
const service = path.join(temp, "service.ts");
const context = path.join(temp, "context.tsx");
const permissions = path.join(temp, "permissions.ts");
const toast = path.join(temp, "toast.ts");
await writeFile(
  context,
  `import { createContext, useContext } from 'react'; export const RosterContext=createContext(null); export const useRoster=()=>useContext(RosterContext);`
);
await writeFile(
  permissions,
  `export const useUserPermissions=()=>({allowPermissions:()=>true}); export const useUser=()=>({data:{id:'coach'}});`
);
await writeFile(toast, `export const TOAST_TYPE={SUCCESS:'success',ERROR:'error'}; export const setToast=()=>{};`);
await writeFile(
  ui,
  `
export { Input } from ${JSON.stringify(path.join(repo, "packages/ui/src/form-fields/input.tsx"))};
export { Button } from ${JSON.stringify(path.join(repo, "packages/ui/src/button/button.tsx"))};
export { AlertModalCore } from ${JSON.stringify(path.join(repo, "packages/ui/src/modals/alert-modal.tsx"))};
export { ModalCore } from ${JSON.stringify(path.join(repo, "packages/ui/src/modals/modal-core.tsx"))};
export { EModalWidth } from ${JSON.stringify(path.join(repo, "packages/ui/src/modals/constants.ts"))};
`
);
await writeFile(
  service,
  `
let current = null;
export class RosterService {
  async getRegistration() { return current; }
  async generateRegistration() {
    current = { token: 'fixture', url: 'http://localhost:8000/auth/player-registration/#token=fixture', short_code: 'KT47-JF6P',
      workspace_name: 'Fixture School', program_name: 'Varsity Basketball', expires_at: new Date(Date.now()+604800000).toISOString() };
    return current;
  }
  async closeRegistration() { current = null; }
  async approvePlayer() { return {}; }
}
`
);
await writeFile(
  fixture,
  `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { RegistrationQRModal } from ${JSON.stringify(path.join(web, "ce/features/roster/components/registration-qr-modal.tsx"))};
import { RosterApprovalButton } from ${JSON.stringify(path.join(web, "ce/features/roster/components/roster-approval-button.tsx"))};
import { RosterContext } from ${JSON.stringify(context)};
function Fixture() { const [open,setOpen]=useState(true); const [pending,setPending]=useState(true); const [coach,setCoach]=useState(true); return <>
<button onClick={()=>setOpen(true)}>Team join link</button>
<button onClick={()=>{setCoach(false);setPending(true);}}>View as athlete</button>
<RosterContext.Provider value={{workspaceSlug:'fixture-school',projectId:'fixture-program',canManage:coach,refetchRoster:async()=>setPending(false)}}>
  <span data-testid="approval">{pending?'Waiting for approval':'Linked'}</span>
  <RosterApprovalButton player={{id:'athlete',player_name:'Alex',registration_status:pending?'pending':null}}/>
</RosterContext.Provider>
{open && <RegistrationQRModal workspaceSlug="fixture-school" projectId="fixture-program" onClose={()=>setOpen(false)}/>}
</>; }
createRoot(document.getElementById('root')).render(<Fixture/>);
`
);
await build({
  entryPoints: [fixture],
  outfile: path.join(temp, "app.js"),
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  define: { "process.env": "{}" },
  nodePaths: [path.join(web, "node_modules"), path.join(repo, "node_modules")],
  plugins: [
    {
      name: "fixture-boundaries",
      setup(builder) {
        builder.onResolve({ filter: /^@plane\/ui$/ }, () => ({ path: ui }));
        builder.onResolve({ filter: /^@\/services\/roster.service$/ }, () => ({ path: service }));
        builder.onResolve({ filter: /\/store\/roster-context$/ }, () => ({ path: context }));
        builder.onResolve({ filter: /^@\/hooks\/store\/user$/ }, () => ({ path: permissions }));
        builder.onResolve({ filter: /^@plane\/propel\/toast$/ }, () => ({ path: toast }));
      },
    },
  ],
});
const tailwindRequire = createRequire(path.join(repo, "packages/tailwind-config/package.json"));
const postcss = tailwindRequire("postcss");
const tailwind = tailwindRequire("tailwindcss");
const css = await postcss([
  tailwind({
    content: [
      path.join(web, "ce/features/roster/components/registration-qr-modal.tsx"),
      path.join(web, "ce/features/roster/components/roster-approval-button.tsx"),
      path.join(repo, "packages/ui/src/modals/*.{ts,tsx}"),
      path.join(repo, "packages/ui/src/button/*.{ts,tsx}"),
    ],
    theme: {
      extend: {
        colors: {
          "custom-background-100": "#191919",
          "custom-background-90": "#242424",
          "custom-text-100": "#fafafa",
          "custom-text-200": "#dedede",
          "custom-text-300": "#a3a3a3",
          "custom-primary-100": "#0ea5e9",
          "custom-border-200": "#404040",
          "custom-backdrop": "#0009",
        },
      },
    },
  }),
]).process("@tailwind base; @tailwind utilities;", { from: undefined });
const server = createServer(async (request, response) => {
  if (request.url === "/app.js") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(await readFile(path.join(temp, "app.js")));
  } else {
    response.setHeader("Content-Type", "text/html");
    response.end(
      `<html><head><style>${css.css} body{background:#101010;color:white;font-family:system-ui}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>`
    );
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error("Browser error:", error.message);
  });
  page.setDefaultTimeout(8000);
  await page.clock.install();
  const origin = "http://127.0.0.1:" + server.address().port;
  await browser.contexts()[0].grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.goto(origin);
  const dialog = page.getByRole("dialog", { name: "Team join code", exact: true });
  const generateQR = dialog.getByRole("button", { name: "Generate QR", exact: true });
  const done = dialog.getByRole("button", { name: "Done", exact: true });
  const teamJoinLink = page.getByRole("button", { name: "Team join link", exact: true });
  await generateQR.waitFor();
  const [generateBounds, doneBounds] = await Promise.all([generateQR.boundingBox(), done.boundingBox()]);
  assert.ok(generateBounds && doneBounds && generateBounds.x + generateBounds.width < doneBounds.x);
  await done.click();
  await dialog.waitFor({ state: "hidden" });
  await teamJoinLink.click();
  await generateQR.click();
  await page.getByRole("button", { name: "Close registration", exact: true }).waitFor();
  await page.getByText("Registration open", { exact: true }).waitFor();
  const qr = page.getByRole("img", { name: "Scan team registration QR", exact: true });
  assert.equal(await qr.count(), 1);
  await page.getByText("KT47-JF6P", { exact: true }).waitFor();
  await dialog.getByText("Short code", { exact: true }).waitFor();
  await dialog.getByText(/remaining$/).waitFor();
  const [qrBounds, linkBounds] = await Promise.all([qr.boundingBox(), dialog.getByLabel("Join link").boundingBox()]);
  assert.ok(qrBounds && linkBounds && qrBounds.x + qrBounds.width < linkBounds.x);
  await page.getByRole("button", { name: "Copy code", exact: true }).click();
  await page.getByRole("button", { name: "Code copied", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "KT47-JF6P");
  await page.getByRole("button", { name: "Copy link", exact: true }).click();
  await page.getByRole("button", { name: "Link copied", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "http://localhost:8000/auth/player-registration/#token=fixture"
  );
  const privateFields = page.locator("[data-support-private]");
  assert.equal(await privateFields.count(), 5);
  if (process.env.QR_SCREENSHOT)
    await page.screenshot({
      path: process.env.QR_SCREENSHOT,
      fullPage: true,
      mask: [privateFields],
      maskColor: "#101820",
    });
  await dialog.getByRole("button", { name: "Show full screen", exact: true }).click();
  const expandedDialog = page.getByRole("dialog", { name: "Invite players", exact: true });
  await expandedDialog.getByText("Scan to join", { exact: true }).waitFor();
  const expandedQR = await qr.boundingBox();
  const expandedLink = await expandedDialog.getByLabel("Join link").boundingBox();
  assert.ok(expandedQR && expandedLink && expandedQR.width === 288);
  assert.ok(expandedQR.y + expandedQR.height < expandedLink.y);
  await expandedDialog.getByText("Team code", { exact: true }).waitFor();
  await expandedDialog.getByRole("button", { name: "Replace invite", exact: true }).waitFor();
  await expandedDialog.getByRole("button", { name: "Close registration", exact: true }).waitFor();
  await expandedDialog.getByRole("button", { name: "Copy code", exact: true }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "KT47-JF6P");
  const inviteLink = await expandedDialog.getByLabel("Join link").inputValue();
  await expandedDialog.getByRole("button", { name: "Replace invite", exact: true }).click();
  const replaceConfirmation = page.getByRole("dialog", { name: "Replace this QR?", exact: true });
  await replaceConfirmation.getByText("KT47-JF6P", { exact: true }).waitFor();
  await replaceConfirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await replaceConfirmation.waitFor({ state: "hidden" });
  assert.equal(await expandedDialog.getByLabel("Join link").inputValue(), inviteLink);
  await page.setViewportSize({ width: 320, height: 720 });
  const narrowQR = await qr.boundingBox();
  assert.ok(narrowQR && narrowQR.x >= 0 && narrowQR.x + narrowQR.width <= 320);
  await expandedDialog.getByRole("button", { name: "Shrink QR", exact: true }).click();
  assert.equal(await qr.getAttribute("width"), "180");
  const shareControls = [
    qr,
    dialog.getByRole("button", { name: "Code copied", exact: true }),
    dialog.getByLabel("Join link"),
  ];
  for (const control of shareControls) {
    const bounds = await control.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320);
  }
  await page.getByRole("button", { name: "Close invite window", exact: true }).click();
  await teamJoinLink.click();
  await page.getByRole("button", { name: "Close registration", exact: true }).waitFor();
  await page.clock.fastForward(604801000);
  await page.getByText("The team invite expired.", { exact: true }).waitFor();
  assert.equal(await qr.count(), 0);
  await generateQR.click();
  const closeRegistration = dialog.getByRole("button", { name: "Close registration", exact: true });
  const closeConfirmation = page.getByRole("dialog", { name: "Close registration?", exact: true });
  await closeRegistration.click();
  await closeConfirmation.getByText(/Requests already sent stay in Join requests/).waitFor();
  await page.keyboard.press("Escape");
  await closeConfirmation.waitFor({ state: "hidden" });
  await qr.waitFor();
  await closeRegistration.click();
  await closeConfirmation.getByRole("button", { name: "Close registration", exact: true }).click();
  await page.getByText("Registration is closed.", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Close invite window", exact: true }).click();
  await page.getByRole("button", { name: "Approve Alex", exact: true }).click();
  await page.getByTestId("approval").filter({ hasText: "Linked" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Approve Alex", exact: true }).count(), 0);
  await page.getByRole("button", { name: "View as athlete", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Approve Alex", exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS: QR lifecycle, one-click approval/roster refresh, and athlete approval-button exclusion");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}

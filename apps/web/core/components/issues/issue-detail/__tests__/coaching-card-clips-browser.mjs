import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const require = createRequire(path.join(web, "package.json"));
const { build } = require(process.env.ESBUILD_PACKAGE_PATH || "esbuild");
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE_PATH || "playwright");
const viewOnly = process.env.COACHING_CLIPS_VIEW_ONLY === "1";
const allowAdding = process.env.COACHING_CLIPS_ALLOW_ADD === "1";
const uploadVideo = process.env.COACHING_CLIPS_UPLOAD_VIDEO === "1";
const outsideProject = process.env.COACHING_CLIPS_OUTSIDE_PROJECT === "1";
const temp = await mkdtemp(path.join(tmpdir(), "coaching-clips-browser-"));
execFileSync("ffmpeg", [
  "-hide_banner",
  "-loglevel",
  "error",
  "-f",
  "lavfi",
  "-i",
  "testsrc2=size=320x180:rate=24",
  "-t",
  "8",
  "-c:v",
  "libx264",
  "-preset",
  "ultrafast",
  "-pix_fmt",
  "yuv420p",
  "-g",
  "24",
  "-hls_time",
  "1",
  "-hls_playlist_type",
  "vod",
  path.join(temp, "film.m3u8"),
]);
await writeFile(path.join(temp, "i18n.ts"), "export const useTranslation = () => ({ t: (value) => value });");
// The standalone esbuild fixture needs Next's named component export.
await writeFile(
  path.join(temp, "next-image.ts"),
  `export { Image as default } from ${JSON.stringify(require.resolve("next/dist/client/image-component"))};`
);
await writeFile(
  path.join(temp, "store.ts"),
  `export const useIssueDetail = () => ({ issue: { fetchIssue: async () => {} }, fetchActivities: async () => {} });
export const useInstance = () => ({ config: { media_library_file_size_limit: 1024 * 1024 } });
export const useProject = () => ({ getProjectById: (id) => id === 'project' ? { event_program: 'Men', event_level: 'Varsity', event_season: '2026-2027' } : undefined });
export const useUserReadOnly = () => false;
export const useWorkspace = () => ({ currentWorkspace: { date_format: 'yyyy-MM-dd' } });`
);
await writeFile(
  path.join(temp, "media.ts"),
  `export const useMediaLibraryItem = () => ({ item: null, isLoading: false });
`
);
await writeFile(
  path.join(temp, "services.ts"),
  `export class IssueService {
  async saveCoachingCardClip(_workspace, _project, _card, values, id) {
    const response = await fetch('/mutation', { method: 'POST', body: JSON.stringify({ operation: id ? 'edit' : 'add', values, id }) });
    if (!response.ok) throw new Error('Save failed'); return response.json();
  }
  async removeCoachingCardClip(_workspace, _project, _card, id) {
    const response = await fetch('/mutation', { method: 'POST', body: JSON.stringify({ operation: 'remove', id }) });
    if (!response.ok) throw new Error('Remove failed'); return response.json();
  }
}`
);
const realHls = path.join(web, "node_modules/hls.js/dist/hls.mjs");
await writeFile(
  path.join(temp, "hls.ts"),
  `import Hls from ${JSON.stringify(realHls)};
export default class CountedHls extends Hls {
 constructor(...args) { super(...args); window.hlsCount = (window.hlsCount || 0) + 1; window.hlsMax = Math.max(window.hlsMax || 0, window.hlsCount); }
 destroy() { window.hlsCount--; super.destroy(); }
}`
);
await writeFile(
  path.join(temp, "fixture.tsx"),
  `import { useEffect, useState } from 'react'; import { createRoot } from 'react-dom/client';
import { CoachingCardClips } from ${JSON.stringify(path.join(web, "core/components/issues/issue-detail/coaching-card-clips.tsx"))};
import { CoachingCardPeekTabs } from ${JSON.stringify(path.join(web, "core/components/issues/peek-overview/coaching-card/tabs.tsx"))};
import { MediaLibraryProvider } from ${JSON.stringify(path.join(web, "ce/features/media-library/store/media-library-context.tsx"))};
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
function Fixture() {
 const [issue, setIssue] = useState(null); const [open, setOpen] = useState(true);
 useEffect(() => { if (open) fetch('/data').then((r) => r.json()).then(setIssue); }, [open]);
 const clips = open && issue && <CoachingCardClips issue={issue} workspaceSlug='team' projectId='project' viewOnly={${viewOnly || uploadVideo}} allowAdding={${allowAdding || uploadVideo}} />;
 return <main style={{ width: 'min(740px, 100%)', margin: 'auto' }}>
 <button onClick={() => { setOpen(!open); setIssue(null); }}>{open ? 'Close card' : 'Reopen card'}</button>
 <button onClick={() => fetch('/fail', { method: 'POST' })}>Fail next save</button>
 {${viewOnly && !allowAdding} ? <div id='clip-peek'>
   <CoachingCardPeekTabs cardId='card' initialTab='coaching-clips' overview={null} discussion={null} clips={clips} audit={null} />
 </div> : clips}
 </main>;
} createRoot(document.getElementById('root')).render(<PathnameContext.Provider value='/team/projects/project/issues'>${outsideProject ? "<Fixture />" : "<MediaLibraryProvider><Fixture /></MediaLibraryProvider>"}</PathnameContext.Provider>);`
);
const bundle = await build({
  absWorkingDir: web,
  entryPoints: [path.join(temp, "fixture.tsx")],
  bundle: true,
  write: false,
  outdir: temp,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  alias: {
    "@": path.join(web, "core"),
    "@/helpers": path.join(web, "helpers"),
    "@/plane-web": path.join(web, "ce"),
    ce: path.join(web, "ce"),
    "@plane/i18n": path.join(temp, "i18n.ts"),
    "next/image": path.join(temp, "next-image.ts"),
    "@/hooks/store/use-issue-detail": path.join(temp, "store.ts"),
    "@/hooks/store/use-instance": path.join(temp, "store.ts"),
    "@/hooks/store/use-project": path.join(temp, "store.ts"),
    "@/hooks/store/use-workspace": path.join(temp, "store.ts"),
    "@/hooks/use-user-readonly": path.join(temp, "store.ts"),
    "@/services/issue/issue.service": path.join(temp, "services.ts"),
    ...(!uploadVideo ? { "ce/features/media-library/hooks/use-media-library-item": path.join(temp, "media.ts") } : {}),
    "hls.js": path.join(temp, "hls.ts"),
  },
  nodePaths: [path.join(web, "node_modules"), path.resolve(web, "../../node_modules")],
  define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" },
  loader: { ".woff2": "dataurl", ".woff": "dataurl", ".svg": "dataurl", ".png": "dataurl" },
});
const utility = path.resolve(web, "../api/plane/utils/coaching_card_clips.py");
const mutate = (data, operation, values, id) =>
  JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        `import importlib.util,json,sys
spec=importlib.util.spec_from_file_location('clips',sys.argv[1]); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
v=json.load(sys.stdin)
print(json.dumps(m.mutate_card_clips(v['data'],v['operation'],v['values'],{'id':'coach','name':'Coach Smith'},'2026-10-06T12:00:00Z',v.get('id'))))`,
        utility,
      ],
      { input: JSON.stringify({ data, operation, values, id }), encoding: "utf8" }
    )
  );
let data = {
  kind: "coaching_card",
  schema_version: 3,
  playlists: [
    {
      id: "game",
      name: "Game",
      clips: [
        {
          id: "original",
          key: "original",
          title: "Original Film",
          source_url: "/film.m3u8",
          start_seconds: 1,
          end_seconds: 7,
          duration_seconds: 6,
          clip_type: "original",
        },
        {
          id: "practice",
          key: "practice",
          title: "Practice Film",
          source_url: "/film.m3u8",
          start_seconds: 2,
          end_seconds: 6,
          duration_seconds: 4,
          clip_type: "practice_check",
        },
      ],
    },
  ],
  primary_clip: {
    playlist_id: "game",
    clip_id: "original",
    source_url: "/film.m3u8",
    start_seconds: 1,
    end_seconds: 7,
  },
  summary: { clip_count: 2 },
};
if (viewOnly) {
  data.playlists[0].clips[0].period = "Quarter 1";
  data.playlists[0].clips[0].game_clock = "03:20-03:26";
  data.playlists[0].clips[1].source_url = "/practice.m3u8";
  data.playlists[0].clips.push(
    ...Array.from({ length: 8 }, (_, index) => ({
      id: `extra-${index}`,
      title: index === 0 ? "Verified Film" : `Reference ${index}`,
      source_url: "/film.m3u8",
      start_seconds: 1,
      end_seconds: 7,
      duration_seconds: 6,
      clip_type: index === 0 ? "verified_on_film" : "reference",
    }))
  );
}
let fail = false;
let failUpload = true;
let uploadedArtifact = null;
let uploadedPackageId;
let finishProcessing = false;
let uploadAttempts = 0;
let processingProgress = 25;
const libraryPath = "/api/workspaces/team/projects/project/media-library/";
const cardPackageId = "coaching-card-card";
let cardPackageExists = false;
let failLibraryList = viewOnly && allowAdding;
const libraryArtifacts = [
  ...Array.from({ length: 25 }, (_, index) => ({
    name: `notes-${index}`,
    title: `Practice notes ${index + 1}`,
    format: "pdf",
    action: "download",
  })),
  { name: "library-video", title: "Library practice", format: "m3u8", action: "play_hls", path: "/film.m3u8" },
  { name: "library-poster", title: "Library practice", format: "thumbnail", action: "preview", link: "library-video" },
  {
    name: "unavailable-video",
    title: "Unavailable film",
    format: "m3u8",
    action: "play_hls",
    path: "/unavailable.m3u8",
  },
];
const issue = () => ({ id: "card", category: "Coaching Card", created_at: "2026-10-01", coaching_card_data: data });
const themeRequire = createRequire(path.resolve(web, "../../packages/tailwind-config/package.json"));
const postcss = themeRequire("postcss");
const tailwindcss = themeRequire("tailwindcss");
const sharedConfig = themeRequire("./tailwind.config.js");
const themeCss = (await readFile(path.join(web, "styles/globals.css"), "utf8")).replace(/^@import.*$/gm, "");
const { css } = await postcss([
  tailwindcss({
    ...sharedConfig,
    content: [
      path.join(web, "core/components/issues/issue-detail/coaching-card-*.tsx"),
      path.join(web, "core/components/issues/peek-overview/coaching-card/tabs.tsx"),
      path.join(web, "core/components/annotation/components/playlist-annotation-overlay.tsx"),
      path.join(web, "../../packages/ui/src/**/*.{ts,tsx}"),
      path.join(web, "../../packages/propel/src/**/*.tsx"),
    ],
  }),
]).process(themeCss, { from: undefined });
const server = createServer(async (req, res) => {
  const requestUrl = new URL(req.url, "http://localhost");
  if (requestUrl.pathname === libraryPath)
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ id: "library" }));
  if (requestUrl.pathname === `${libraryPath}packages/` && req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    assert.equal(request.id, cardPackageId);
    const status = cardPackageExists ? 200 : 201;
    cardPackageExists = true;
    return res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ id: cardPackageId }));
  }
  if (requestUrl.pathname === `${libraryPath}packages/library/artifacts/` && req.method === "GET") {
    if (failLibraryList) {
      failLibraryList = false;
      return res.writeHead(503, { "Content-Type": "application/json" }).end(JSON.stringify({ detail: "Unavailable" }));
    }
    const query = requestUrl.searchParams.get("q")?.toLowerCase() ?? "";
    const matches = libraryArtifacts.filter((artifact) => artifact.title.toLowerCase().includes(query));
    const pageSize = Number(requestUrl.searchParams.get("per_page"));
    const payload = pageSize
      ? { results: matches.slice(0, pageSize), next_page_results: matches.length > pageSize }
      : matches;
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(payload));
  }
  if (
    [`${libraryPath}packages/library/artifacts/`, `${libraryPath}packages/${cardPackageId}/artifacts/`].includes(
      requestUrl.pathname
    ) &&
    req.method === "POST"
  ) {
    uploadAttempts++;
    uploadedPackageId = requestUrl.pathname.split("/").at(-3);
    const bytes = [];
    for await (const chunk of req) bytes.push(chunk);
    const form = await new Response(Buffer.concat(bytes), {
      headers: { "Content-Type": req.headers["content-type"] },
    }).formData();
    assert.equal(form.get("file").name, "Practice upload.mp4");
    assert.equal(form.get("format"), "mp4");
    assert.equal(form.get("action"), "play");
    assert.equal(form.get("work_item_id"), "card");
    const { program, level, season } = JSON.parse(form.get("meta"));
    assert.deepEqual({ program, level, season }, { program: "Men", level: "Varsity", season: "2026-2027" });
    assert.ok(form.get("file").size > 0);
    if (failUpload) {
      failUpload = false;
      return res
        .writeHead(500, { "Content-Type": "application/json" })
        .end(JSON.stringify({ detail: "Upload interrupted" }));
    }
    uploadedArtifact = {
      name: form.get("name"),
      title: form.get("title"),
      format: "m3u8",
      action: "play_hls",
      path: "/film.m3u8",
      link: null,
      created_at: "2026-10-16T00:00:00Z",
      updated_at: "2026-10-16T00:00:00Z",
      meta: {
        duration_seconds: 8,
        transcode_status: "PROCESSING",
        transcode_job_id: "transcode",
        transcode_progress: 0,
        hls_pending: true,
        hls_direct: true,
      },
      transcode_job: { job_id: "transcode", status: "QUEUED" },
    };
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(uploadedArtifact));
  }
  if (requestUrl.pathname.includes("/transcode/jobs/"))
    return res.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        status: finishProcessing ? "COMPLETED" : "PROCESSING",
        progress: finishProcessing ? 100 : processingProgress,
      })
    );
  if (
    uploadedArtifact &&
    requestUrl.pathname === `${libraryPath}packages/${uploadedPackageId}/artifacts/${uploadedArtifact.name}/`
  )
    return res.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify([
        {
          ...uploadedArtifact,
          meta: {
            ...uploadedArtifact.meta,
            transcode_status: finishProcessing ? "COMPLETED" : "PROCESSING",
            transcode_progress: finishProcessing ? 100 : 0,
            hls_pending: !finishProcessing,
          },
        },
      ])
    );
  if (req.url === "/fixture.js")
    return res
      .writeHead(200, { "Content-Type": "text/javascript" })
      .end(bundle.outputFiles.find((file) => file.path.endsWith(".js")).text);
  if (req.url === "/data")
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(issue()));
  if (req.url === "/fail") {
    fail = true;
    return res.writeHead(200).end();
  }
  if (req.url === "/mutation") {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (fail) {
      fail = false;
      return res.writeHead(500).end();
    }
    const { operation, values = {}, id } = JSON.parse(body);
    data = mutate(data, operation, values, id);
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(issue()));
  }
  if (req.url === "/practice.m3u8") {
    return res
      .writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl" })
      .end(await readFile(path.join(temp, "film.m3u8")));
  }
  if (/^\/film(?:\d+\.ts|\.m3u8)$/.test(req.url)) {
    const bytes = await readFile(path.join(temp, req.url.slice(1)));
    return res
      .writeHead(200, { "Content-Type": req.url.endsWith("m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t" })
      .end(bytes);
  }
  if (req.url?.includes("unavailable")) return res.writeHead(404).end();
  res
    .writeHead(200, { "Content-Type": "text/html" })
    .end(
      `<html><head><style>${css} body { font: 13px system-ui; background: rgb(var(--color-background-100)); color: rgb(var(--color-text-100)); padding: 20px; } video { width: 100%; aspect-ratio: 16/9; } [data-coaching-player] { position: relative; } button { cursor:pointer; }</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`
    );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  try {
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
  } catch (error) {
    console.error("Player startup:", errors, await page.locator("body").innerText());
    throw error;
  }
  assert.equal(await page.locator("video").count(), 1);
  if (viewOnly || uploadVideo) {
    const currentClip = page.getByRole("region", { name: "Current clip", exact: true });
    await currentClip.getByRole("heading", { name: "Original Film", exact: true }).waitFor({ timeout: 2500 });
    assert.equal(await currentClip.locator("video").count(), 1);
    assert.equal(await page.getByRole("textbox", { name: /Stream link/ }).count(), 0);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await currentClip.getByRole("button", { name: "Copy stream link", exact: true }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), new URL("/film.m3u8", page.url()).href);
    for (const width of [390, 2483]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator("main").evaluate((main, viewportWidth) => {
        main.style.width = viewportWidth > 1600 ? "50vw" : "100%";
      }, width);
      const player = await currentClip.locator("video").boundingBox();
      assert.ok(player && player.x >= 0 && player.x + player.width <= width);
      assert.ok(player.width <= 1024, "the inline player stays a readable size on a wide display");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await page.locator("video").count(), 1);
    }
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.locator("main").evaluate((main) => {
      main.style.width = "min(740px, 100%)";
    });
  }
  if (uploadVideo) {
    const clipHeader = page.getByRole("heading", { name: "Clips", exact: true }).locator("../..");
    assert.equal(
      await clipHeader.getByRole("button", { name: "Add clip", exact: true }).count(),
      1,
      "Add clip belongs beside the clip count above the list"
    );
    const originalClips = data.playlists
      .flatMap((playlist) => playlist.clips)
      .map(({ id, source_url, start_seconds, end_seconds }) => ({ id, source_url, start_seconds, end_seconds }));
    await page.getByRole("button", { name: "Add clip", exact: true }).click();
    const dialog = page.getByRole("dialog");
    assert.equal(await dialog.getByLabel("Video preview", { exact: true }).count(), 0);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
      await page.waitForFunction(
        (expected) =>
          getComputedStyle(document.querySelector('[role="dialog"] form').parentElement).backgroundColor === expected,
        theme === "light" ? "rgb(255, 255, 255)" : "rgb(25, 25, 25)",
        { timeout: 3000 }
      );
      const colors = await dialog.locator("form").evaluate((form) => ({
        background: getComputedStyle(form.parentElement).backgroundColor,
        title: getComputedStyle(form.querySelector("input[required]")).color,
      }));
      assert.equal(colors.background, theme === "light" ? "rgb(255, 255, 255)" : "rgb(25, 25, 25)");
      assert.equal(colors.title, theme === "light" ? "rgb(23, 23, 23)" : "rgb(229, 229, 229)");
      const titleField = dialog.getByLabel("Clip title", { exact: true });
      assert.ok(
        await titleField.evaluate((input) => {
          const field = input.getBoundingClientRect();
          const form = input.closest("fieldset").getBoundingClientRect();
          return Math.abs(field.left - form.left) <= 1 && Math.abs(field.right - form.right) <= 1;
        }),
        "Clip title fills the form width"
      );
      await page.screenshot({ path: path.join(temp, `add-clip-${theme}-desktop.png`) });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
      const bounds = await dialog.getByRole("button", { name: "Add clip", exact: true }).boundingBox();
      assert.ok(bounds.y + bounds.height <= 844, "Add clip remains visible on mobile");
      await page.screenshot({ path: path.join(temp, `add-clip-${theme}-mobile.png`) });
      await page.setViewportSize({ width: 1100, height: 900 });
    }
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    for (const label of [
      "Video URL",
      "Start (seconds or timecode)",
      "End (optional)",
      "Source / event name",
      "Period",
      "Game clock",
      "Tags (comma separated)",
    ]) {
      assert.equal(
        await dialog.getByLabel(label, { exact: true }).count(),
        0,
        `${label} must be absent from the new-clip form`
      );
    }
    assert.equal(await dialog.getByRole("button", { name: "Add clip", exact: true }).isDisabled(), true);
    const coachNote = dialog.getByRole("textbox", { name: "Coach note", exact: true });
    assert.ok((await coachNote.boundingBox()).height >= 100, "Coach note has room for multiple lines");
    await coachNote.fill("Watch the first step.\nKeep your shoulders square.");
    assert.equal(await dialog.locator("video").count(), 0, "The existing video must not be preloaded into a new clip");
    assert.equal(
      await dialog.getByText("Video source", { exact: true }).count(),
      0,
      "New external clips must not offer the card's existing clips as a source"
    );
    await dialog.getByRole("button", { name: "Upload new video", exact: true }).waitFor({ timeout: 5000 });
    const fileInput = dialog.getByLabel("Upload video file", { exact: true });
    await fileInput.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
    await dialog.getByRole("alert").waitFor();
    assert.equal(uploadAttempts, 0, "Unsupported files must not reach the upload API");
    await fileInput.setInputFiles({
      name: "Practice upload.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.alloc(1024 * 1024 + 1),
    });
    assert.equal(uploadAttempts, 0, "Oversized files must not reach the upload API");
    await fileInput.setInputFiles({
      name: "Practice upload.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.from("test video bytes"),
    });
    await dialog.getByRole("button", { name: "Retry Practice upload.mp4", exact: true }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Add clip", exact: true }).isDisabled(), true);
    await dialog.getByRole("button", { name: "Retry Practice upload.mp4", exact: true }).click();
    await dialog.getByText("Processing", { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Add clip", exact: true }).isDisabled(), true);
    const titleInput = dialog.getByLabel("Clip title", { exact: true });
    await titleInput.fill("   ");
    assert.equal(
      await dialog.getByRole("button", { name: "Add clip", exact: true }).isDisabled(),
      true,
      "A whitespace-only title is invalid"
    );
    await dialog.locator("form").evaluate((form) => form.requestSubmit());
    await dialog.getByRole("alert").filter({ hasText: "Enter a clip title" }).waitFor({ timeout: 5000 });
    await titleInput.fill("  Uploaded practice rep  ");
    await dialog.getByRole("button", { name: "Add clip", exact: true }).waitFor();
    await page.waitForFunction(
      () => !document.querySelector('[role="dialog"] button[type="submit"]').disabled,
      undefined,
      {
        timeout: 5000,
      }
    );
    assert.equal(finishProcessing, false, "Adding a clip must not wait for transcoding");
    assert.equal(await dialog.locator("video").count(), 0, "The add clip form has no video player");
    assert.equal(await dialog.getByRole("button", { name: "Set start", exact: true }).count(), 0);
    assert.equal(await dialog.getByRole("button", { name: "Set end", exact: true }).count(), 0);
    await page.screenshot({ path: path.join(temp, "add-uploaded-clip-desktop.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
    const submitBounds = await dialog.getByRole("button", { name: "Add clip", exact: true }).boundingBox();
    assert.ok(submitBounds.y + submitBounds.height <= 844, "Save action remains visible on mobile");
    await page.screenshot({ path: path.join(temp, "add-uploaded-clip-mobile.png") });
    await page.setViewportSize({ width: 1100, height: 900 });
    fail = true;
    await dialog.getByRole("button", { name: "Add clip", exact: true }).click();
    await dialog.getByRole("alert").waitFor();
    await dialog.getByRole("button", { name: "Add clip", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const added = data.playlists
      .flatMap((playlist) => playlist.clips)
      .find((clip) => clip.title === "Uploaded practice rep");
    assert.equal(uploadedPackageId, cardPackageId, "clip uploads bypass the program Media Library");
    assert.deepEqual(added.source_media, { package_id: cardPackageId, artifact_id: uploadedArtifact.name });
    assert.equal(added.start_seconds, 0);
    assert.equal(added.end_seconds, null);
    assert.equal(added.note, "Watch the first step.\nKeep your shoulders square.");
    assert.equal(data.playlists.flatMap((playlist) => playlist.clips).length, originalClips.length + 1);
    assert.deepEqual(
      data.playlists
        .flatMap((playlist) => playlist.clips)
        .filter((clip) => originalClips.some(({ id }) => id === clip.id))
        .map(({ id, source_url, start_seconds, end_seconds }) => ({ id, source_url, start_seconds, end_seconds })),
      originalClips,
      "Adding uploaded footage must preserve every existing clip and its source range"
    );
    assert.equal(uploadAttempts, 2, "Retrying the card save must reuse the uploaded video");
    const progress = page.getByRole("progressbar", { name: "Uploaded practice rep processing progress", exact: true });
    await progress.waitFor({ timeout: 5000 });
    assert.equal(await progress.getAttribute("aria-valuenow"), "25");
    assert.equal(await page.getByText("Unable to load this clip.", { exact: true }).count(), 0);
    await page.screenshot({ path: path.join(temp, "clip-processing-progress.png") });
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.getByRole("button", { name: "Reopen card", exact: true }).click();
    await page.getByRole("button", { name: "Toggle playlist: Coaching evidence", exact: true }).click();
    await progress.waitFor({ timeout: 5000 });
    processingProgress = 65;
    await page.waitForFunction(
      () =>
        document
          .querySelector('[role="progressbar"][aria-label="Uploaded practice rep processing progress"]')
          ?.getAttribute("aria-valuenow") === "65",
      undefined,
      { timeout: 12000 }
    );
    finishProcessing = true;
    await progress.waitFor({ state: "hidden", timeout: 12000 });
    await page.getByRole("button", { name: "Play clip: Uploaded practice rep", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector("video")?.currentTime > 0 && !document.querySelector("video").paused
    );
    await page.screenshot({ path: path.join(temp, "add-clip-header.png") });
    assert.deepEqual(errors, []);
    console.log(
      "PASS: upload and title validation, save while transcoding continues, save retry without reupload, original clip preservation, and playback after processing."
    );
    console.log(`Screenshots: ${temp}`);
  } else if (viewOnly && allowAdding) {
    await page.getByRole("button", { name: "Fail next save", exact: true }).click();
    await page.getByRole("button", { name: "Add clip", exact: true }).click();
    const dialog = page.getByRole("dialog");
    const clipType = dialog.locator("label").filter({ hasText: "Clip type" }).getByRole("button");
    const clipTypes = page.locator('[role="listbox"][data-prevent-outside-click]');
    for (const label of ["Game Film", "Game Film", "Coach Added Clip"]) {
      await clipType.click();
      await clipTypes.getByText(label, { exact: true }).click();
      await clipTypes.waitFor({ state: "detached", timeout: 2000 });
      assert.equal(await clipType.textContent(), label);
    }
    await dialog.getByRole("button", { name: "Choose from media library", exact: true }).click();
    await dialog.getByRole("alert").filter({ hasText: "Unable to load videos from the media library." }).waitFor();
    await dialog.getByRole("button", { name: "Retry", exact: true }).click();
    const searchVideos = dialog.getByRole("textbox", { name: "Search project videos", exact: true });
    await dialog.getByRole("button", { name: "Select project video", exact: true }).waitFor();
    await searchVideos.fill("Practice notes");
    await dialog.getByRole("status").filter({ hasText: "No videos found" }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Select project video", exact: true }).count(), 0);
    await searchVideos.fill("");
    const addClip = dialog.getByRole("button", { name: "Add clip", exact: true });
    await dialog.getByRole("status").filter({ hasText: "Choose a video source." }).waitFor();
    await dialog.getByLabel("Clip title", { exact: true }).fill("New coaching footage");
    assert.equal(await addClip.isDisabled(), true, "a title alone does not provide a video source");
    await dialog.getByRole("button", { name: "Select project video", exact: true }).click();
    const libraryVideo = page.getByRole("option", { name: "Library practice", exact: true });
    await libraryVideo.waitFor({ timeout: 2000 });
    assert.equal(await libraryVideo.count(), 1, "the video and its poster must appear as one choice");
    assert.equal(await page.getByRole("option", { name: /Practice notes/ }).count(), 0);
    await libraryVideo.click();
    await clipTypes.waitFor({ state: "detached", timeout: 2000 });
    await dialog.getByRole("status").filter({ hasText: "Selected video Library practice" }).waitFor({ timeout: 2500 });
    assert.equal(await addClip.isEnabled(), true, "selecting a video with a title enables Add clip");
    assert.equal(await dialog.getByRole("button", { name: "Use video", exact: true }).count(), 0);
    const clipTitle = dialog.getByLabel("Clip title", { exact: true });
    const coachNote = dialog.getByRole("textbox", { name: "Coach note", exact: true });
    await coachNote.fill("Review the first step.");
    await dialog.getByRole("button", { name: "Remove selected video", exact: true }).click({ timeout: 2500 });
    await dialog.getByRole("status").filter({ hasText: "Choose a video source." }).waitFor();
    assert.equal(await addClip.isDisabled(), true);
    assert.equal(await clipTitle.inputValue(), "New coaching footage");
    assert.equal(await coachNote.inputValue(), "Review the first step.");
    const chooseVideo = dialog.getByRole("button", { name: "Choose from media library", exact: true });
    assert.equal(await chooseVideo.evaluate((button) => button === document.activeElement), true);
    await chooseVideo.click();
    await dialog.getByRole("button", { name: "Select project video", exact: true }).click();
    await libraryVideo.click();
    await dialog.getByRole("status").filter({ hasText: "Selected video Library practice" }).waitFor();
    await clipTitle.clear();
    await dialog.getByRole("status").filter({ hasText: "Enter a clip title." }).waitFor();
    assert.equal(await addClip.isDisabled(), true);
    await clipTitle.fill("New coaching footage");
    assert.equal(await dialog.locator("video").count(), 0, "Choosing library footage does not create a preview player");
    await dialog.getByRole("button", { name: "Add clip", exact: true }).click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(
      await dialog.getByText("Clip title", { exact: true }).locator("..").locator("input").inputValue(),
      "New coaching footage"
    );
    await dialog.getByRole("button", { name: "Add clip", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const savedVideo = data.playlists
      .flatMap((playlist) => playlist.clips)
      .find((clip) => clip.title === "New coaching footage");
    assert.deepEqual(savedVideo.source_media, { package_id: "library", artifact_id: "library-video" });
    await page.getByRole("button", { name: "Play clip: New coaching footage", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector("video")?.currentTime > 0 && !document.querySelector("video").paused
    );
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.getByRole("button", { name: "Reopen card", exact: true }).click();
    await page
      .getByRole("button", { name: /^Toggle playlist:/ })
      .first()
      .waitFor();
    for (const toggle of await page.getByRole("button", { name: /^Toggle playlist:/ }).all()) {
      if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    }
    await page.getByRole("button", { name: "Play clip: New coaching footage", exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS: clip browser adds footage, retains failed draft, persists the clip, and plays real HLS video.");
  } else if (viewOnly) {
    for (const label of [
      "Clip details",
      "Created by",
      "Created",
      "Add clip",
      "Set start",
      "Set end",
      "Oldest first",
      "Newest first",
      "Edit details",
      "Remove from card",
    ]) {
      assert.equal(await page.getByText(label, { exact: true }).count(), 0, `${label} must be absent in view mode`);
    }
    assert.equal(await page.getByRole("button", { name: "Clip actions" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Back 0.1 seconds" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Forward 0.1 seconds" }).count(), 0);
    const cards = page.getByRole("button", { name: /^Play clip:/ });
    assert.equal(await cards.count(), 10);
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    assert.equal(await cards.nth(0).locator("img").getAttribute("data-image-fallback"), "true");
    assert.notEqual(
      await cards
        .nth(0)
        .locator("img")
        .evaluate((image) => getComputedStyle(image).filter),
      "none"
    );
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    assert.equal(
      await cards
        .nth(0)
        .locator("img")
        .evaluate((image) => getComputedStyle(image).filter),
      "none"
    );
    assert.equal(await cards.nth(0).getByText("Q1 · 03:20 → 03:26", { exact: true }).count(), 1);
    assert.equal(await cards.nth(2).getByText("Verified Film", { exact: true }).count(), 1);
    const firstBounds = await cards.nth(0).boundingBox();
    const secondBounds = await cards.nth(1).boundingBox();
    assert.equal(firstBounds.y, secondBounds.y, "Cards share one horizontal row");
    assert.ok(firstBounds.width >= 220 && firstBounds.width <= 260);
    const thumbnail = await cards.nth(0).locator("img").boundingBox();
    assert.ok(Math.abs(thumbnail.width / thumbnail.height - 16 / 9) < 0.02);
    assert.equal(await cards.nth(0).getAttribute("aria-pressed"), "true");
    await page.evaluate(() => {
      window.originalVideo = document.querySelector("video");
    });
    await page.getByRole("button", { name: "Play clip: Practice Film", exact: true }).click();
    await page
      .getByRole("region", { name: "Current clip", exact: true })
      .getByRole("heading", { name: "Practice Film", exact: true })
      .waitFor();
    await page.waitForFunction(
      () => document.querySelector("video")?.currentTime >= 2 && !document.querySelector("video").paused
    );
    assert.equal(await cards.nth(1).getAttribute("aria-pressed"), "true");
    assert.equal(
      await page.evaluate(() => window.originalVideo === document.querySelector("video")),
      true,
      "Selection reuses the video element"
    );
    assert.equal(await page.evaluate(() => window.hlsCount), 1);
    assert.equal(await page.evaluate(() => window.hlsMax), 1);
    await page.getByRole("button", { name: "Pause clip", exact: true }).click();
    await cards.nth(0).focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector("video").paused);
    assert.equal(await cards.nth(0).getAttribute("aria-pressed"), "true");
    // Finish each clip through the real player and verify playlist wraparound.
    for (let index = 0; index < 10; index++) {
      await page.waitForFunction(
        () => !document.querySelector("video").paused && document.querySelector("video").readyState >= 2
      );
      await page.evaluate(() => {
        const video = document.querySelector("video");
        video.currentTime = 6.95;
      });
      const nextIndex = (index + 1) % 10;
      await page.waitForFunction((nextIndex) => {
        const cards = document.querySelectorAll('button[aria-label^="Play clip:"]');
        return cards[nextIndex]?.getAttribute("aria-pressed") === "true" && !document.querySelector("video").paused;
      }, nextIndex);
      assert.equal(await page.evaluate(() => window.originalVideo === document.querySelector("video")), true);
      assert.equal(await page.evaluate(() => window.hlsCount), 1);
    }
    await page.getByRole("button", { name: "Pause clip", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 900 });
    assert.equal((await cards.nth(0).boundingBox()).y, (await cards.nth(1).boundingBox()).y);
    const viewport = page.locator("[data-radix-scroll-area-viewport]");
    assert.ok(await viewport.evaluate((element) => element.scrollWidth > element.clientWidth));
    await viewport.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    assert.ok(await viewport.evaluate((element) => element.scrollLeft > 0));
    await page.screenshot({ path: path.join(temp, "filmstrip-mobile.png") });
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.screenshot({ path: path.join(temp, "filmstrip-desktop.png") });
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.waitForFunction(() => window.hlsCount === 0);
    // Two selected playlists stay separate and play in their saved order.
    const originalPlaylists = data.playlists;
    const originalPrimary = data.primary_clip;
    data.primary_clip = null;
    data.playlists = [
      {
        id: "run",
        name: "Run Goal",
        clips: [
          {
            id: "run",
            title: "Run",
            source_url: "/film.m3u8",
            start_seconds: 4,
            end_seconds: 5,
            duration_seconds: 1,
            playback_mode: "source",
          },
          {
            id: "goal",
            title: "Field Goal",
            source_url: "/film.m3u8",
            start_seconds: 2,
            end_seconds: 3,
            duration_seconds: 1,
            playback_mode: "source",
          },
        ],
      },
      {
        id: "pass",
        name: "Pass Complete",
        clips: [
          {
            id: "pass-1",
            title: "Pass 1",
            source_url: "/practice.m3u8",
            start_seconds: 1,
            end_seconds: 2,
            duration_seconds: 1,
            playback_mode: "source",
          },
          {
            id: "pass-2",
            title: "Pass 2",
            source_url: "/practice.m3u8",
            start_seconds: 3,
            end_seconds: 4,
            duration_seconds: 1,
            playback_mode: "source",
          },
        ],
      },
    ];
    await page.getByRole("button", { name: "Reopen card", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    assert.equal(await page.getByRole("list", { name: "Run Goal clips", exact: true }).count(), 1);
    const runDropdown = page.getByRole("button", { name: "Toggle playlist: Run Goal", exact: true });
    const passDropdown = page.getByRole("button", { name: "Toggle playlist: Pass Complete", exact: true });
    assert.equal(await runDropdown.count(), 1);
    assert.equal(await runDropdown.getAttribute("aria-expanded"), "true");
    assert.equal(await passDropdown.getAttribute("aria-expanded"), "false");
    await runDropdown.click();
    assert.equal(await page.getByRole("list", { name: "Run Goal clips", exact: true }).count(), 0);
    await runDropdown.click();
    await passDropdown.click();
    assert.equal(await page.getByRole("list", { name: "Pass Complete clips", exact: true }).count(), 1);
    assert.deepEqual(
      await page
        .locator('button[aria-label^="Play clip:"]')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label"))),
      ["Play clip: Run", "Play clip: Field Goal", "Play clip: Pass 1", "Play clip: Pass 2"]
    );
    assert.equal(await page.getByRole("button", { name: "Next playlist", exact: true }).count(), 0);
    await page.getByRole("button", { name: "Play playlist: Pass Complete", exact: true }).click();
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return (
        document.querySelector('button[aria-label="Play clip: Pass 1"]')?.getAttribute("aria-pressed") === "true" &&
        !video.paused
      );
    });
    await page.getByRole("button", { name: "Play playlist: Run Goal", exact: true }).click();
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return (
        document.querySelector('button[aria-label="Play clip: Run"]')?.getAttribute("aria-pressed") === "true" &&
        !video.paused
      );
    });
    await page.evaluate(() => {
      document.querySelector("video").currentTime = 4.95;
    });
    await page.waitForFunction(
      () =>
        document.querySelector('button[aria-label="Play clip: Field Goal"]')?.getAttribute("aria-pressed") === "true" &&
        !document.querySelector("video").paused
    );
    await page.evaluate(() => {
      document.querySelector("video").currentTime = 2.95;
    });
    await page.waitForFunction(
      () =>
        document.querySelector('button[aria-label="Play clip: Pass 1"]')?.getAttribute("aria-pressed") === "true" &&
        !document.querySelector("video").paused
    );
    assert.equal(await page.evaluate(() => window.hlsMax), 1);
    await page.getByRole("button", { name: "Pause clip", exact: true }).click();
    assert.equal(await passDropdown.getAttribute("aria-expanded"), "true");
    assert.equal(await runDropdown.getAttribute("aria-expanded"), "false");
    await page.screenshot({ path: path.join(temp, "separate-playlists.png"), fullPage: true });
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.waitForFunction(() => window.hlsCount === 0);
    data.playlists = originalPlaylists;
    data.primary_clip = originalPrimary;
    // Legacy cards retain recording timestamps while both entries point to
    // one combined playlist. The second entry must start at its own offset.
    data.primary_clip = null;
    data.playlists[0].clips = [200, 325].map((start, index) => ({
      id: `combined-${index}`,
      title: `Combined ${index}`,
      source_url: "/film.m3u8",
      start_seconds: start,
      end_seconds: start + 3,
      duration_seconds: 3,
    }));
    await page.getByRole("button", { name: "Reopen card", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    await page.getByRole("button", { name: "Play clip: Combined 1", exact: true }).click();
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return !video.paused && video.currentTime >= 3 && video.currentTime < 6;
    });
    await page.evaluate(() => {
      document.querySelector("video").currentTime = 5.95;
    });
    await page.waitForFunction(() => {
      const selected = document.querySelector('button[aria-label="Play clip: Combined 0"]');
      const video = document.querySelector("video");
      return selected?.getAttribute("aria-pressed") === "true" && !video.paused && video.currentTime < 3;
    });
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.waitForFunction(() => window.hlsCount === 0);
    // Saved uploaded-video annotations render on the same player at their time.
    data.source_media = {
      package_id: "package",
      artifact_id: "annotated",
      title: "Upload",
      annotations: [
        {
          id: "saved-drawing",
          type: "rectangle",
          startTime: 1,
          endTime: 2,
          x: 100,
          y: 100,
          width: 250,
          height: 200,
          style: { stroke: "#ff0000", color: "#ff0000", strokeWidth: 5, opacity: 1 },
        },
      ],
    };
    data.playlists[0].clips = [
      {
        id: "annotated",
        title: "Annotated",
        source_url: "/film.m3u8",
        start_seconds: 0,
        end_seconds: 6,
        duration_seconds: 6,
      },
      {
        id: "external",
        association_id: "external",
        title: "External footage",
        source_url: "/practice.m3u8",
        start_seconds: 0,
        end_seconds: 6,
        duration_seconds: 6,
        playback_mode: "source",
      },
    ];
    await page.getByRole("button", { name: "Reopen card", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    await page.evaluate(() => {
      document.querySelector("video").currentTime = 1.5;
    });
    await page.waitForFunction(() => {
      const canvas = document.querySelector("canvas");
      if (!canvas || !canvas.width || !canvas.height) return false;
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some((value, index) => index % 4 === 3 && value > 0);
    });
    const peek = page.locator("#clip-peek");
    const tabs = peek.getByRole("tablist");
    const canvas = peek.getByLabel("Video annotations", { exact: true });
    await peek.evaluate((element) => {
      element.style.height = "400px";
      element.style.overflowY = "auto";
      const tabs = element.querySelector('[role="tablist"]').getBoundingClientRect();
      const drawing = element.querySelector("canvas").getBoundingClientRect();
      element.scrollTop = drawing.top + drawing.height * 0.2 - (tabs.top + tabs.height / 2);
    });
    const tabsRect = await tabs.boundingBox();
    const canvasRect = await canvas.boundingBox();
    const lineY = canvasRect.y + canvasRect.height * 0.2;
    assert.ok(lineY > tabsRect.y && lineY < tabsRect.y + tabsRect.height, "The saved drawing overlaps the sticky tabs");
    const tabsWithDrawing = await tabs.screenshot();
    await canvas.evaluate((element) => (element.style.visibility = "hidden"));
    const tabsWithoutDrawing = await tabs.screenshot();
    assert.ok(tabsWithDrawing.equals(tabsWithoutDrawing), "Saved drawing must be painted beneath the sticky tabs");
    await canvas.evaluate((element) => (element.style.visibility = ""));
    await peek.evaluate((element) => {
      element.style.height = "";
      element.style.overflowY = "";
    });
    await page.evaluate(() => {
      document.querySelector("video").currentTime = 2.5;
    });
    await page.waitForFunction(() => {
      const canvas = document.querySelector("canvas");
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.every((value, index) => index % 4 !== 3 || value === 0);
    });
    await page.getByRole("button", { name: "Play clip: External footage", exact: true }).click();
    await page.waitForFunction(
      () => !document.querySelector("video").paused && document.querySelector("video").readyState >= 2
    );
    await page.getByRole("button", { name: "Pause clip", exact: true }).click();
    await page.evaluate(() => {
      document.querySelector("video").currentTime = 1.5;
    });
    assert.equal(
      await page.locator("canvas").count(),
      0,
      "The original video's annotations must not overlay separate external footage"
    );
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.waitForFunction(() => window.hlsCount === 0);
    assert.deepEqual(errors, []);
    console.log(
      `PASS: horizontal view-only filmstrip, reused player, playlist advance and wraparound, timed saved annotations, keyboard selection, responsive scrolling. Screenshots: ${temp}`
    );
  } else {
    await page.getByRole("button", { name: "Play clip: Practice Film", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector("video")?.currentTime >= 2 && !document.querySelector("video").paused
    );
    await page.getByRole("button", { name: "Pause clip", exact: true }).click();
    await page.getByRole("button", { name: "1x", exact: true }).click();
    await page.getByRole("option", { name: "0.25x", exact: true }).click();
    assert.equal(await page.locator("video").evaluate((v) => v.playbackRate), 0.25);
    await page.getByRole("button", { name: "Enter clip fullscreen", exact: true }).click();
    await page.waitForFunction(() => Boolean(document.fullscreenElement));
    await page.getByRole("button", { name: "0.25x", exact: true }).click();
    await page.getByRole("option", { name: "0.5x", exact: true }).click();
    assert.equal(await page.locator("video").evaluate((v) => v.playbackRate), 0.5);
    await page.getByRole("button", { name: "Exit clip fullscreen", exact: true }).click();
    await page.waitForFunction(() => !document.fullscreenElement);
    await page.getByRole("button", { name: "Back 5 seconds", exact: true }).click();
    await page.waitForFunction(() => Math.abs(document.querySelector("video").currentTime - 2) < 0.1);
    await page.getByRole("button", { name: "Forward 0.1 seconds", exact: true }).click();
    await page.waitForFunction(() => Math.abs(document.querySelector("video").currentTime - 2.1) < 0.05);
    await page.getByRole("button", { name: "Back 0.1 seconds", exact: true }).click();
    await page.getByRole("button", { name: "Forward 5 seconds", exact: true }).click();
    await page.waitForFunction(() => Math.abs(document.querySelector("video").currentTime - 6) < 0.1);
    await page.getByRole("slider", { name: "Clip volume" }).fill("0.5");
    assert.equal(await page.locator("video").evaluate((v) => v.volume), 0.5);
    await page.getByRole("button", { name: "Mute clip", exact: true }).click();
    assert.equal(await page.locator("video").evaluate((v) => v.muted), true);
    await page.getByRole("slider", { name: "Seek clip" }).fill("1");
    await page.waitForFunction(() => Math.abs(document.querySelector("video").currentTime - 3) < 0.2);
    await page.getByRole("button", { name: "Set start", exact: true }).click();
    await page.getByRole("slider", { name: "Seek clip" }).fill("2.5");
    await page.getByRole("button", { name: "Set end", exact: true }).click();
    await page.getByRole("button", { name: "Add this range" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Clip title", { exact: true }).locator("..").locator("input").fill("Corrected footwork");
    await dialog
      .getByText("Coach note", { exact: true })
      .locator("..")
      .locator("textarea")
      .fill("Watch the first step");
    await page.request.post(`http://127.0.0.1:${server.address().port}/fail`);
    await dialog.getByRole("button", { name: "Add clip", exact: true }).click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(
      await dialog.getByText("Clip title", { exact: true }).locator("..").locator("input").inputValue(),
      "Corrected footwork"
    );
    await dialog.getByRole("button", { name: "Add clip", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Play clip: Corrected footwork", exact: true }).waitFor();
    await page.getByRole("button", { name: "Close card" }).click();
    await page.waitForFunction(() => window.hlsCount === 0);
    await page.getByRole("button", { name: "Reopen card" }).click();
    await page.getByRole("button", { name: "Play clip: Corrected footwork", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    const row = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Play clip: Corrected footwork", exact: true }) });
    await row.getByRole("button", { name: "Clip actions" }).click();
    await page.getByRole("menuitem", { name: "Remove from card", exact: true }).click();
    await page.getByRole("dialog").getByText("Remove clip?", { exact: true }).waitFor();
    assert.equal(await page.locator('button[aria-label="Play clip: Corrected footwork"]').count(), 1);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
    await row.getByRole("button", { name: "Clip actions" }).click();
    await page.getByRole("menuitem", { name: "Remove from card", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove clip", exact: true }).click();
    await page.getByRole("button", { name: "Play clip: Corrected footwork", exact: true }).waitFor({ state: "hidden" });
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    assert.equal(data.summary.clip_count, 2);
    assert.equal(
      await page.evaluate(() => window.hlsCount),
      1,
      "Only the card player remains after closing the preview"
    );
    assert.ok(await page.evaluate(() => window.hlsMax <= 2), "At most the card player and modal preview may be loaded");
    await page.waitForFunction(() => !document.querySelector('[data-headlessui-portal] [role="dialog"]'));
    await page.getByRole("button", { name: "Play selected clip", exact: true }).waitFor();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({ path: path.join(temp, "clips-mobile.png"), fullPage: true });
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.screenshot({ path: path.join(temp, "clips-desktop.png"), fullPage: true });
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.screenshot({ path: path.join(temp, "clips-dark.png"), fullPage: true });
    console.log(
      "Dark control styling:",
      await page.getByRole("button", { name: "Play clip", exact: true }).evaluate((button) => ({
        classes: button.className,
        background: getComputedStyle(button).backgroundColor,
        iconWidth: button.querySelector("svg").getBoundingClientRect().width,
      }))
    );

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole("button", { name: "Add clip", exact: true }).click();
    const failureDialog = page.getByRole("dialog");
    await failureDialog.getByRole("button", { name: "Choose from media library", exact: true }).click();
    await failureDialog.getByRole("button", { name: "Select project video", exact: true }).click();
    await page.getByRole("option", { name: "Unavailable film", exact: true }).click();
    await failureDialog.getByRole("status").filter({ hasText: "Selected video Unavailable film" }).waitFor();
    await failureDialog
      .getByText("Clip title", { exact: true })
      .locator("..")
      .locator("input")
      .fill("Unavailable film");
    await failureDialog.getByRole("button", { name: "Add clip", exact: true }).click();
    await failureDialog.waitFor({ state: "hidden" });
    await page.getByText("Unable to load this clip.", { exact: true }).waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.getByText("Unable to load this clip.", { exact: true }).waitFor({ timeout: 20000 });
    assert.equal(await page.evaluate(() => window.hlsCount), 1);
    assert.ok(await page.evaluate(() => window.hlsMax <= 2));
    for (const playlist of [...data.playlists])
      for (const clip of [...playlist.clips]) {
        await page.request.post(`http://127.0.0.1:${server.address().port}/mutation`, {
          data: { operation: "remove", id: clip.association_id },
        });
      }
    await page.getByRole("button", { name: "Close card" }).click();
    await page.getByRole("button", { name: "Reopen card" }).click();
    await page.getByText("No clips added yet.", { exact: true }).waitFor();
    assert.equal(await page.locator("video").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS: real HLS playback, one instance, controls, range capture, failure retention, durable reopen, confirmed removal, fullscreen, precision seek, error/retry and empty state."
    );
    console.log(`Screenshots: ${temp}`);
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}

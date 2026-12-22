// Exercise real roster state and components with in-memory API fixtures; no accounts are modified.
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
const previewEnabled = process.env.NEXT_PUBLIC_ROSTER_ACCOUNT_DELETION_PREVIEW_ENABLED === "true";
const temp = await mkdtemp(path.join(tmpdir(), "roster-lifecycle-browser-"));
const files = {};
const put = async (name, source) => {
  files[name] = path.join(temp, `${name}.tsx`);
  await writeFile(files[name], source);
};
await put(
  "ui",
  `
import React from 'react';
export { Header } from ${JSON.stringify(path.join(repo, "packages/ui/src/header/header.tsx"))};
export { Loader } from ${JSON.stringify(path.join(repo, "packages/ui/src/loader.tsx"))};
export { Row } from ${JSON.stringify(path.join(repo, "packages/ui/src/row/row.tsx"))};
export { Popover } from ${JSON.stringify(path.join(repo, "packages/ui/src/popovers/popover.tsx"))};
export const cn=(...args)=>args.filter(Boolean).join(' ');
export const Breadcrumbs=({children,className})=><nav className={className}>{children}</nav>;
export const ToggleSwitch=({value,onChange,label,disabled})=><button type="button" role="switch" aria-checked={value} aria-label={label} disabled={disabled} onClick={()=>onChange(!value)} />;
export const Avatar=({name,src})=>src?<img src={src} alt={name}/>:<span aria-hidden="true">{name?.slice(0,1)}</span>;
export const Button=React.forwardRef(({children,onClick,disabled,type='button',variant,size,loading,unstyled,prependIcon,appendIcon,...props},ref)=><button ref={ref} type={type} onClick={onClick} disabled={disabled||loading} {...props}>{children}</button>);
export const Checkbox=({checked,onClick,disabled,'aria-label':label})=><input type="checkbox" checked={checked} readOnly onClick={onClick} disabled={disabled} aria-label={label}/>;
export const CustomMenu=({children,customButton,label,ariaLabel})=>ariaLabel==='Export roster'||ariaLabel==='More ways to add players'||ariaLabel?.startsWith('Actions for ')?<button aria-label={ariaLabel}>{customButton||label||'…'}</button>:<div>{customButton}{children}</div>;
CustomMenu.MenuItem=Button;
CustomMenu.SubMenu=({children})=><div>{children}</div>;
export const CustomSelect=({children,label})=><div>{label}{children}</div>; CustomSelect.Option=({children})=><span>{children}</span>;
export const Input=props=><input {...props}/>; export const TextArea=props=><textarea {...props}/>;
export const EModalPosition={}, EModalWidth={};
export const ModalCore=({children,isOpen})=>isOpen?<div role="dialog">{children}</div>:null;
export const AlertModalCore=({isOpen,title,content,handleClose,handleSubmit,primaryButtonText,isSubmitting})=>isOpen?<div role="dialog" aria-label={title}><h2>{title}</h2>{content}<button onClick={handleClose}>Cancel</button><button disabled={isSubmitting} onClick={handleSubmit}>{primaryButtonText.default}</button></div>:null;
`
);
await put(
  "boundaries",
  `
import React, { useSyncExternalStore } from 'react';
export const PageHead=()=>null; export const useParams=()=>({workspaceSlug:'school',projectId:'team'});
const subscribe=(onChange)=>{window.addEventListener('popstate',onChange);return ()=>window.removeEventListener('popstate',onChange)};
const useLocation=()=>new URL(useSyncExternalStore(subscribe,()=>window.location.href));
export const usePathname=()=>useLocation().pathname;
export const useSearchParams=()=>useLocation().searchParams;
export const useSelectedLayoutSegment=()=>usePathname().endsWith('/roster/groups')?'groups':null;
const navigate=(href,replace=false)=>{window.history[replace?'replaceState':'pushState'](null,'',href);window.dispatchEvent(new PopStateEvent('popstate'))};
const router={push:(href)=>navigate(href),replace:(href)=>navigate(href,true)};
export const useRouter=()=>router;
export const Dialog={Title:({children})=><h2>{children}</h2>};
export { Popover, Transition } from ${JSON.stringify(require.resolve("@headlessui/react"))};
export default function Link({children,href,onClick,...props}){return <a href={href} {...props} onClick={event=>{
  onClick?.(event);
  if(!event.defaultPrevented&&href?.startsWith('/school/projects/team/roster')){event.preventDefault();navigate(href)}
}}>{children}</a>};
export const ExtendedAppHeader=({header})=><><button aria-label="Toggle sidebar">☰</button><div className="w-full">{header}</div></>;
export const CommonProjectBreadcrumbs=()=> <span className="block truncate">NFL football / Roster</span>;
export const CountChip=({count})=><span className="shrink-0">{count}</span>;
export const useProject=()=>({loader:undefined});
export const RosterFilterDropdown=()=> <button aria-label="Filter">Filter</button>;
export const RosterDisplayDropdown=()=> <button aria-label="Columns">Columns</button>;
export const EUserPermissions={ADMIN:20,MEMBER:15}; export const EUserPermissionsLevel={WORKSPACE:'workspace',PROJECT:'project'};
export const API_BASE_URL='';
export const useUser=()=>({data:{id:'coach-fixture'}});
export const useUserPermissions=()=>({allowPermissions:(roles)=>roles.includes(15)||window.testRole==='admin'});
export const useUserReadOnly=()=>window.testReadOnly;
export const getFileURL=(path)=>path||undefined;
export {checkEmailValidity} from ${JSON.stringify(path.join(repo, "packages/utils/src/string.ts"))};
export const cn=(...classes)=>classes.filter(Boolean).join(' ');
export const TOAST_TYPE={SUCCESS:'success',ERROR:'error'}; export const setToast=(toast)=>{window.lastToast=toast};
export const dismissToast=()=>{};
`
);
await put(
  "metadata",
  `
export default function Sport({onChange}) { return <select aria-label="Sport" onChange={(e)=>onChange(e.target.value)}><option/><option>Basketball</option></select>; }
export function ProjectEventMetadataFields({control}) { return <>
  <select aria-label="Season" onChange={e=>control._formValues.event_season=e.target.value}><option/><option>2026-2027</option></select>
  <select aria-label="Division" onChange={e=>control._formValues.event_program=e.target.value}><option/><option>Women</option></select>
  <select aria-label="Level" onChange={e=>control._formValues.event_level=e.target.value}><option/><option>Varsity</option></select>
</>; }
`
);
await put("empty", `import React from 'react'; export const RosterEmptyState=()=> <p>No players yet. Add player</p>;`);
await put(
  "service",
  `
const mk=(id,name,status,user=null,registration_status=null)=>({id,player_name:name,status,user,registration_status,jersey_number:'17',created_at:'2026-11-18',updated_at:'2026-11-18'});
let roster=[{...mk('a','Alex','active','account-a'),position:'QB',account_avatar_url:'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='},mk('b','Blake','inactive','account-b'),mk('c','Casey','injured','account-c'),mk('p','Pending','pending',null,'pending')];
const groups=[{id:'captains',name:'Captains',description:'Team leadership',color:'#3f76ff',player_ids:['a'],created_at:'2026-11-18',updated_at:'2026-11-18'}];
let events=[{id:'old',roster_identity:'former',player_name:'Former Athlete',jersey_number:'42',action:'removed',previous_status:'active',status:'removed',created_at:'2026-11-18',actor_name:'Coach',has_account:true}];
const teams=[], seasons=[], staff=[];
let registration = null;
let registrationVersion = 0;
const response=(results)=>({results:structuredClone(results),next:null,previous:null});
window.requests=[];
export class AuthService { async requestCSRFToken() { return {csrf_token:'fixture-csrf'}; } }
export class APIService {
  async get(url) {
    if(!url.includes('view=capabilities'))throw Error('Unexpected diagnostics GET');
    return {data:{enabled:true,can_report:true,sharing_enabled:!window.localReportsOnly}};
  }
  async post(url, body) {
    window.requests.push(['diagnostic',url,body]);
    const incident={id:'1'.repeat(32),reference:'LOCAL-FIXTURE',analysis_status:'completed',submission_status:'not-submitted',can_share:true};
    if(body.mode==='send'&&window.failReportSend)throw Error('Fixture delivery failure');
    if(body.mode==='send'){incident.submission_status='received';incident.support_reference='KAN-FIXTURE';}
    return {data:{incident}};
  }
}
export const teamSeasonError=(e)=>e.message;
export class TeamSeasonService {
 async correctAccount(w,p,id,current,replacement){window.requests.push(['correct',id,current,replacement]); const row=roster.find(r=>r.id===id);row.user=replacement;row.email='';row.account_link_held=!replacement;return row;}
 async readPage(w,route){
   if(route==='teams')return response(teams);
   if(route.endsWith('/seasons'))return response(seasons);
   if(route.endsWith('/staff'))return response(staff);
   if(route==='staff-options')return response([{id:'operator',name:'Operator Fixture'}]);
   return response([]);
 }
 async createTeam(w,name){const team={id:'team-1',name};teams.push(team);return team;}
 async addSeason(w,team,data){window.requests.push(['season',team,data]);const row={...data,id:'season-1',project_id:'project-1',archived:false};seasons.push(row);return row;}
 async setStaff(w,season,id,values){window.requests.push(['assign',season,id,values]);staff.splice(0,staff.length,{id,name:'Operator Fixture',...values});}
 async clearStaff(){staff.splice(0,staff.length);}
}
export class WorkspaceService { async fetchWorkspaceMembers(){return [{id:'membership',role:1,is_active:true,member:{id:'avery-account',first_name:'Avery',last_name:'Lee',email:'avery@example.com',is_bot:false}}]} }
export class RosterService {
 async getRegistration(){return registration}
 async generateRegistration(){
   registrationVersion += 1;
   registration={version:String(registrationVersion),url:'https://school.example/auth/player-registration/#token=fixture-'+registrationVersion,
     workspace_name:'School',program_name:'NFL football',short_code:registrationVersion===1?'KT47-JF6P':'XZ79-WM5D',
     expires_at:new Date(Date.now()+(window.qrLifetime||60000)).toISOString()};
   return registration;
 }
 async closeRegistration(){registration=null}
 async createRosterPlayer(w,p,payload){window.requests.push(['create',payload]);if(window.failCreate)throw {error:'Fixture save failure'};const row={...payload,id:'created-'+roster.length,program_id:p,user:payload.existing_account_id??null,created_at:'2026-11-18',updated_at:'2026-11-18'};roster.push(row);return structuredClone(row)}
 async getRoster(){return structuredClone(roster)}
 async getRosterGroups(){return {groups:structuredClone(groups),managers:[]}}
 async createRosterGroup(w,p,details){const group={...details,id:'group-'+(groups.length+1),created_at:'2026-11-18',updated_at:'2026-11-18'};groups.push(group);return structuredClone(group)}
 async previewPlayerAccountDeletion(){if(window.previewError)throw window.previewError;const enabled=!!window.allowDelete;return {enabled, confirmation:enabled?'reviewed-batch':null, impact:{workspace_memberships:1,program_memberships:2,personal_cards:3,shared_cards:4,roster_entries:5,profile_images:1,private_messages:2,private_attachments:0,activity_progress:0,join_records:1}}}
 async getRosterEvents(){if(window.failEvents)throw {error:'Fixture history failure'}; return structuredClone(events)}
 async updateRosterPlayer(w,p,id,payload){window.requests.push(['patch',id,payload]); if(window.failStatus)throw {error:'Fixture status failure'};const row=roster.find(r=>r.id===id);Object.assign(row,payload);if(payload.status==='inactive')row.jersey_number=null;return structuredClone(row)}
 async deleteRosterPlayer(w,p,id){window.requests.push(['remove',id]);const row=roster.find(r=>r.id===id);roster=roster.filter(r=>r.id!==id);events.unshift({id:'event-'+id,roster_identity:id,player_name:row.player_name,jersey_number:row.jersey_number,action:'removed',previous_status:row.status,status:'removed',created_at:'2026-11-18',actor_name:'Coach',has_account:!!row.user})}
 async declinePlayer(w,p,id){window.requests.push(['decline',id]);const row=roster.find(r=>r.id===id);if(row.status==='pending')roster=roster.filter(r=>r.id!==id);else {row.registration_status=null;row.registration_email=null;row.registration_name=null;}}
 async deletePlayerAccount(w,p,id,confirmation){window.requests.push(['account',id,confirmation]);roster=roster.map(r=>r.id===id?{...r,user:null}:r);events=events.map(e=>e.roster_identity===id?{...e,has_account:false}:e)}
 async approvePlayer(w,p,id){const row=roster.find(r=>r.id===id);row.status='active';row.registration_status=null;row.user='approved';return row}
 async resendPlayerInvitation(w,p,id){window.requests.push(['resend',id]);const row=roster.find(r=>r.id===id);row.invitation_delivery={status:'queued',retry_after:'2099-01-01T00:00:00Z'};return structuredClone(row)}
 async issuePlayerResetCode(w,p,id,user){window.requests.push(['reset',id,user]);return {code:'KT47-JF6P-KT47-JF6P',expiresAt:'2099-01-01T00:00:00Z'}}
}
window.emptyRoster=()=>{roster=[]};
window.addCorrectionFixture=()=>{roster.push(mk('correction','Correction Athlete','active','wrong-account'))};
window.renameRosterPlayer=(id,name)=>{roster.find((player)=>player.id===id).player_name=name};
window.addRosterClaim=()=>{roster.push({...mk('claim','Roster Athlete','active',null,'pending'),jersey_number:'10',registration_email:'claimant@example.com',registration_name:'Account Name'})};
window.addDeliveryFixture=()=>{roster.push({...mk('mail','Mail Athlete','active'),email:'mail@example.com',account_status:'invitation_pending',invitation_delivery:{status:'failed',retry_after:null}})};
window.acceptFixtureEmail=()=>{roster.find(r=>r.id==='mail').invitation_delivery={status:'accepted',retry_after:'2099-01-01T00:00:00Z'}};
`
);
await put(
  "fixture",
  `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {useSearchParams,useSelectedLayoutSegment} from 'next/navigation';
import {RosterProvider,useRoster} from ${JSON.stringify(path.join(web, "ce/features/roster/store/roster-context.tsx"))};
import RosterPage from ${JSON.stringify(path.join(web, "ce/features/roster/components/roster-page.tsx"))};
import {RosterViews} from ${JSON.stringify(path.join(web, "ce/features/roster/components/roster-views.tsx"))};
import {RosterGroupsPage} from ${JSON.stringify(path.join(web, "ce/features/roster/components/roster-groups/roster-groups-page.tsx"))};
import {TeamSeasonAdmin} from ${JSON.stringify(path.join(web, "ce/features/programs/team-season-admin.tsx"))};
import ProjectRosterLayout from ${JSON.stringify(path.join(web, "app/(all)/[workspaceSlug]/(projects)/projects/(detail)/[projectId]/roster/layout.tsx"))};
window.testRole='member';
window.testReadOnly=new URLSearchParams(location.search).has('read-only');
function Controls(){const r=useRoster();return <><input aria-label="Search roster" value={r.searchValue} onChange={e=>r.setSearchValue(e.target.value)}/><button onClick={r.openCreatePlayerModal}>Add fixture player</button><button onClick={()=>{window.emptyRoster();r.refetchRoster()}}>Empty fixture</button><button onClick={()=>{window.addRosterClaim();r.refetchRoster()}}>Add claim fixture</button><button onClick={()=>{window.addDeliveryFixture();r.refetchRoster()}}>Add delivery fixture</button><button onClick={()=>{window.addCorrectionFixture();r.refetchRoster()}}>Add correction fixture</button></>}
function Fixture(){const [role,setRole]=useState('member'),[teams,setTeams]=useState(false);return <><button onClick={()=>{window.testRole='admin';setRole('admin')}}>Become admin fixture</button><button onClick={()=>setTeams(true)}>Open team admin fixture</button>{teams?<TeamSeasonAdmin/>:<RosterProvider key={role}><Controls/><RosterViews showGroups={false}><RosterPage/></RosterViews></RosterProvider>}</>}
function LayoutFixture(){
  const showGroups=useSelectedLayoutSegment()==='groups';
  const openJoinRequests=useSearchParams().has('layout');
  return <main id="roster-layout" className="flex h-screen max-w-full flex-col overflow-hidden">
    <ProjectRosterLayout>{showGroups?<RosterGroupsPage/>:<RosterPage openJoinRequests={openJoinRequests}/>}</ProjectRosterLayout>
  </main>;
}
createRoot(document.getElementById('root')).render(location.search === '?layout' || location.pathname.startsWith('/school/projects/team/roster')
  ? <LayoutFixture/>
  : <Fixture/>);
`
);
await put(
  "roster-layout-exports",
  `export { RosterProvider } from ${JSON.stringify(path.join(web, "ce/features/roster/store/roster-context.tsx"))};
export { RosterViews } from ${JSON.stringify(path.join(web, "ce/features/roster/components/roster-views.tsx"))};
export { ProjectRosterHeader } from ${JSON.stringify(path.join(web, "ce/features/roster/components/project-roster-header.tsx"))};`
);
await build({
  entryPoints: [files.fixture],
  outfile: path.join(temp, "app.js"),
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  define: {
    "process.env": "{}",
    ...(previewEnabled && { "process.env.NEXT_PUBLIC_ROSTER_ACCOUNT_DELETION_PREVIEW_ENABLED": '"true"' }),
  },
  nodePaths: [path.join(web, "node_modules"), path.join(repo, "node_modules")],
  plugins: [
    {
      name: "fixture-boundaries",
      setup(builder) {
        builder.onResolve({ filter: /^@plane\/(ui|propel\/button)$/ }, () => ({ path: files.ui }));
        builder.onResolve({ filter: /^\.\.?\/utils$/ }, ({ importer }) => {
          if (importer.startsWith(path.join(repo, "packages/ui/src")))
            return { path: path.join(repo, "packages/ui/src/utils/classname.tsx") };
        });
        builder.onResolve({ filter: /^@headlessui\/react$/ }, () => ({ path: files.boundaries }));
        builder.onResolve({ filter: /^@\/plane-web\/features\/roster$/ }, () => ({
          path: files["roster-layout-exports"],
        }));
        builder.onResolve({ filter: /^@\/components\/core\/(app-header|content-wrapper)$/ }, ({ path: id }) => ({
          path: path.join(web, `core/${id.slice(2)}.tsx`),
        }));
        builder.onResolve(
          {
            filter:
              /^(\.\/roster-dropdowns|@\/hooks\/store\/use-project|@\/components\/common\/count-chip|@\/plane-web\/components\/(breadcrumbs\/common|common\/extended-app-header)|next\/image)$/,
          },
          () => ({ path: files.boundaries })
        );
        builder.onResolve(
          {
            filter:
              /^(@\/hooks\/store\/user|@\/hooks\/use-user-readonly|@\/components\/core\/page-title|next\/navigation|next\/link|@plane\/constants|@plane\/propel\/toast|@plane\/utils)$/,
          },
          () => ({ path: files.boundaries })
        );
        builder.onResolve({ filter: /^@\/services\/(api|auth|roster|team-season|workspace).service$/ }, () => ({
          path: files.service,
        }));
        builder.onResolve(
          { filter: /^@\/components\/(dropdowns\/sport-property|project\/event-metadata-fields)$/ },
          () => ({ path: files.metadata })
        );
        builder.onResolve({ filter: /^\.\/roster-empty-state$/ }, () => ({ path: files.empty }));
      },
    },
  ],
});
const tailwindRequire = createRequire(path.join(repo, "packages/tailwind-config/package.json"));
const tailwindConfig = tailwindRequire("./tailwind.config.js");
const postcss = tailwindRequire("postcss");
const tailwind = tailwindRequire("tailwindcss");
const { css } = await postcss([
  tailwind({
    ...tailwindConfig,
    content: [
      files.fixture,
      path.join(web, "ce/features/roster/components/*.tsx"),
      path.join(web, "ce/features/roster/components/roster-groups/*.tsx"),
      path.join(web, "core/components/core/{app-header,content-wrapper}.tsx"),
      path.join(repo, "packages/ui/src/{header,row}/*.{ts,tsx}"),
    ],
  }),
]).process("@tailwind base; @tailwind utilities;", { from: undefined });
const server = createServer(async (req, res) => {
  if (req.url === "/app.js") {
    res.setHeader("Content-Type", "text/javascript");
    res.end(await readFile(path.join(temp, "app.js")));
  } else {
    res.setHeader("Content-Type", "text/html");
    res.end(
      `<html><head>${req.url === "/?layout" || req.url.startsWith("/school/projects/team/roster") ? `<style>${css}</style>` : ""}</head><body><div id="root"></div><script src="/app.js"></script></body></html>`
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
  const layout = await browser.newPage();
  layout.setDefaultTimeout(8000);
  const errors = [];
  layout.on("pageerror", (error) => errors.push(error.message));
  await layout.goto("http://127.0.0.1:" + server.address().port + "/?layout");
  const panel = layout.locator("#roster-layout");
  const search = panel.getByRole("textbox", { name: "Search roster", exact: true });
  const teamLink = panel.getByRole("button", { name: "Team join link", exact: true });
  const refreshButton = panel.getByRole("button", { name: "Refresh", exact: true });
  const accountSummary = panel.locator('[aria-label="Account summary"]');
  const tabs = panel.getByRole("tablist", { name: "Roster views", exact: true });
  await panel.getByRole("tab", { name: "Join requests (1)", exact: true }).waitFor();
  const widths = [
    [320, 320],
    [360, 360],
    [697, 697],
    [1280, 650],
    [1280, 1280],
  ];
  for (const [viewport, width] of widths) {
    await layout.setViewportSize({ width: viewport, height: 960 });
    await panel.evaluate((root, size) => {
      root.style.width = `${size}px`;
    }, width);
    const headerBounds = await panel.locator(":scope > div").first().boundingBox();
    const tabsBounds = await tabs.boundingBox();
    for (const control of [search, teamLink]) {
      const bounds = await control.boundingBox();
      assert.ok(
        bounds.y >= headerBounds.y && bounds.y + bounds.height <= headerBounds.y + headerBounds.height,
        `header controls must fit within the header at ${width}px`
      );
    }
    assert.ok(tabsBounds.y >= headerBounds.y + headerBounds.height, `tabs must clear the toolbar at ${width}px`);
    assert.equal(
      await tabs.evaluate((list) => list.scrollWidth <= list.clientWidth),
      true,
      `all roster tabs must fit within the toolbar at ${width}px`
    );
    for (const control of [search, teamLink, refreshButton, accountSummary]) {
      const bounds = await control.boundingBox();
      assert.ok(
        bounds.x >= headerBounds.x && bounds.x + bounds.width <= headerBounds.x + width,
        `header controls must fit the panel width at ${width}px`
      );
    }
  }
  await teamLink.click();
  const joinDialog = layout.getByRole("dialog");
  await joinDialog.getByRole("heading", { name: "Team join code", exact: true }).waitFor();
  const generateQR = joinDialog.getByRole("button", { name: "Generate QR", exact: true });
  const replaceInvite = joinDialog.getByRole("button", { name: "Replace QR", exact: true });
  await generateQR.click();
  await replaceInvite.waitFor();
  await joinDialog.getByRole("button", { name: "Done", exact: true }).click();
  await joinDialog.waitFor({ state: "hidden" });
  assert.equal(await teamLink.count(), 1);
  assert.equal(await panel.getByRole("button", { name: "QR & code", exact: true }).count(), 0);
  await layout.setViewportSize({ width: 320, height: 800 });
  await panel.evaluate((root) => {
    root.style.width = "320px";
  });
  await teamLink.click();
  const qr = joinDialog.getByRole("img", { name: "Scan team registration QR", exact: true });
  await qr.waitFor();
  const qrBounds = await qr.boundingBox();
  assert.ok(qrBounds.width >= 156);
  assert.ok(qrBounds.x >= 0 && qrBounds.x + qrBounds.width <= 320);
  assert.equal(await qr.locator("xpath=..").getAttribute("data-support-private"), "true");
  const teamCodeLabel = joinDialog.getByText("Short code", { exact: true });
  await teamCodeLabel.waitFor({ timeout: 2000 });
  const teamCode = teamCodeLabel.locator("xpath=..").locator("code");
  assert.equal(await teamCode.innerText(), "KT47-JF6P");
  assert.equal(await teamCode.getAttribute("data-support-private"), "true");
  await layout.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const copyTeamCode = joinDialog.getByRole("button", { name: "Copy code", exact: true });
  await copyTeamCode.click();
  await joinDialog.getByRole("button", { name: "Code copied", exact: true }).waitFor();
  assert.equal(await layout.evaluate(() => navigator.clipboard.readText()), "KT47-JF6P");
  await joinDialog.getByRole("button", { name: "Copy link", exact: true }).click();
  await joinDialog.getByRole("button", { name: "Link copied", exact: true }).waitFor();
  assert.equal(
    await layout.evaluate(() => navigator.clipboard.readText()),
    await joinDialog.getByLabel("Join link").inputValue()
  );
  const qrPath = await qr.locator("path").last().getAttribute("d");
  await replaceInvite.click();
  const replaceConfirmation = layout.getByRole("dialog", { name: "Replace this QR?", exact: true });
  await replaceConfirmation.getByRole("button", { name: "Replace QR", exact: true }).click();
  await layout.waitForFunction(() => document.getElementById("roster-registration-link")?.value.endsWith("fixture-2"));
  assert.notEqual(await qr.locator("path").last().getAttribute("d"), qrPath);
  assert.equal(await teamCode.innerText(), "XZ79-WM5D");
  await copyTeamCode.waitFor();
  await joinDialog.getByRole("button", { name: "Close registration", exact: true }).click();
  const closeConfirmation = layout.getByRole("dialog", { name: "Close registration?", exact: true });
  await closeConfirmation.getByRole("button", { name: "Close registration", exact: true }).click();
  await generateQR.waitFor();
  await qr.waitFor({ state: "hidden" });
  await layout.evaluate(() => {
    window.qrLifetime = 2000;
  });
  await generateQR.click();
  await qr.waitFor();
  await qr.waitFor({ state: "hidden", timeout: 5000 });
  await generateQR.waitFor();
  await joinDialog.getByRole("button", { name: "Done", exact: true }).click();
  await joinDialog.waitFor({ state: "hidden" });
  const groupsTab = tabs.getByRole("tab", { name: "Group(2)", exact: true });
  const inactiveTab = tabs.getByRole("tab", { name: "Inactive (1)", exact: true });
  await groupsTab.waitFor();
  await inactiveTab.click();
  await inactiveTab.press("ArrowRight");
  await layout.waitForURL("**/roster/groups");
  const groupsPanel = panel.getByRole("tabpanel", { name: /^Group\(\d+\)$/ });
  const captains = groupsPanel.getByRole("link", { name: "Open Captains", exact: true });
  await captains.waitFor();
  assert.equal(await groupsTab.getAttribute("aria-selected"), "true");
  assert.equal(await groupsTab.innerText(), "Group(2)");
  assert.equal(await groupsTab.evaluate((tab) => document.activeElement === tab), true);
  await groupsPanel.getByRole("link", { name: "Open Quarterbacks", exact: true }).waitFor();
  const rosterHeader = panel.locator(":scope > div").first();
  const breadcrumb = rosterHeader.getByText("NFL football / Roster", { exact: true });
  const groupActions = rosterHeader.getByRole("group", { name: "Group actions", exact: true });
  const addGroup = groupActions.getByRole("button", { name: "Add group", exact: true });
  const newGroupTile = groupsPanel
    .getByRole("region", { name: "Custom groups", exact: true })
    .getByRole("button", { name: "New group", exact: true });
  await addGroup.waitFor();
  await newGroupTile.waitFor();
  assert.equal(await groupsPanel.getByRole("button", { name: "Add group", exact: true }).count(), 0);
  assert.equal(await groupsPanel.getByText("2 groups", { exact: true }).count(), 0);
  const mobileHeaderBounds = await rosterHeader.boundingBox();
  const mobileOverviewActionsBounds = await groupActions.boundingBox();
  assert.ok(mobileOverviewActionsBounds.x >= mobileHeaderBounds.x);
  assert.ok(
    mobileOverviewActionsBounds.x + mobileOverviewActionsBounds.width <= mobileHeaderBounds.x + mobileHeaderBounds.width
  );
  assert.ok(
    mobileOverviewActionsBounds.y + mobileOverviewActionsBounds.height <=
      mobileHeaderBounds.y + mobileHeaderBounds.height
  );
  await layout.setViewportSize({ width: 1280, height: 800 });
  await panel.evaluate((root) => {
    root.style.width = "1280px";
  });
  const overviewTabsBounds = await tabs.boundingBox();
  const overviewActionsBounds = await groupActions.boundingBox();
  const breadcrumbBounds = await breadcrumb.boundingBox();
  assert.ok(overviewActionsBounds.x >= overviewTabsBounds.x + overviewTabsBounds.width);
  assert.ok(overviewActionsBounds.y + overviewActionsBounds.height <= overviewTabsBounds.y);
  assert.ok(
    Math.abs(
      overviewActionsBounds.y + overviewActionsBounds.height / 2 - breadcrumbBounds.y - breadcrumbBounds.height / 2
    ) < 2
  );
  await layout.setViewportSize({ width: 320, height: 800 });
  await panel.evaluate((root) => {
    root.style.width = "320px";
  });
  await groupActions.getByRole("button", { name: "Search groups or creators", exact: true }).click();
  const overviewSearch = groupActions.getByRole("searchbox", { name: "Search groups or creators", exact: true });
  await overviewSearch.fill("Captains");
  await groupsPanel.getByRole("link", { name: "Open Quarterbacks", exact: true }).waitFor({ state: "hidden" });
  await newGroupTile.waitFor({ state: "hidden" });
  await overviewSearch.clear();
  await search.waitFor({ state: "hidden" });
  await captains.click();
  await layout.waitForURL("**/roster/groups?group=captains");
  const groupNavigation = panel.getByRole("group", { name: "Group navigation", exact: true });
  const backToGroups = groupNavigation.getByRole("link", { name: "Back to groups", exact: true });
  const switchGroup = groupNavigation.getByRole("button", { name: "Captains", exact: true });
  await backToGroups.waitFor();
  const groupSearch = groupActions.getByRole("searchbox", { name: "Search players", exact: true });
  const groupFilters = groupActions.getByRole("button", { name: "Filters", exact: true });
  const groupDisplay = groupActions.getByRole("button", { name: "Display", exact: true });
  const addGroupPlayers = groupActions.getByRole("button", { name: "Add players", exact: true });
  const groupDetails = groupActions.getByRole("button", { name: "Group details", exact: true });
  const groupMenu = groupActions.getByRole("button", { name: "Actions for Captains", exact: true });
  await groupSearch.waitFor();
  assert.equal(await groupsPanel.getByRole("searchbox", { name: "Search players", exact: true }).count(), 0);
  const detailMobileHeaderBounds = await rosterHeader.boundingBox();
  const detailMobileActionsBounds = await groupActions.boundingBox();
  assert.ok(
    detailMobileActionsBounds.y + detailMobileActionsBounds.height <=
      detailMobileHeaderBounds.y + detailMobileHeaderBounds.height
  );
  const mobileBounds = await panel.boundingBox();
  for (const control of [
    backToGroups,
    switchGroup,
    groupSearch,
    groupFilters,
    groupDisplay,
    addGroupPlayers,
    groupDetails,
    groupMenu,
  ]) {
    const bounds = await control.boundingBox();
    assert.ok(bounds.x >= mobileBounds.x && bounds.x + bounds.width <= mobileBounds.x + mobileBounds.width);
  }
  await layout.setViewportSize({ width: 1280, height: 800 });
  await panel.evaluate((root) => {
    root.style.width = "1280px";
  });
  const navigationBounds = await groupNavigation.boundingBox();
  const tabBounds = await tabs.boundingBox();
  const actionBounds = await groupActions.boundingBox();
  const detailBreadcrumbBounds = await breadcrumb.boundingBox();
  const navigationGap = tabBounds.x - navigationBounds.x - navigationBounds.width;
  assert.ok(navigationGap >= 0 && navigationGap <= 24, "group navigation must sit beside the roster tabs");
  assert.ok(actionBounds.x >= tabBounds.x + tabBounds.width, "group actions must sit at the right of the header");
  assert.ok(actionBounds.y + actionBounds.height <= tabBounds.y, "group actions must sit above the roster tabs");
  assert.ok(Math.abs(navigationBounds.y + navigationBounds.height / 2 - tabBounds.y - tabBounds.height / 2) < 2);
  assert.ok(
    Math.abs(actionBounds.y + actionBounds.height / 2 - detailBreadcrumbBounds.y - detailBreadcrumbBounds.height / 2) <
      2
  );
  await switchGroup.click();
  const groupSwitcherSearch = groupNavigation.getByRole("searchbox", { name: "Search groups", exact: true });
  await groupSwitcherSearch.waitFor();
  await switchGroup.press("Escape");
  await groupSwitcherSearch.waitFor({ state: "hidden" });
  await groupSearch.fill("No such player");
  await groupsPanel.getByText("No players match", { exact: true }).waitFor();
  await groupSearch.clear();
  await groupDetails.click();
  await groupsPanel.getByRole("complementary", { name: "Group details", exact: true }).waitFor({ state: "hidden" });
  await layout.reload();
  await groupsPanel.getByRole("button", { name: "Alex", exact: true }).waitFor();
  await groupsTab.press("ArrowLeft");
  await layout.waitForURL("**/roster");
  await panel.getByRole("tabpanel", { name: "Inactive (1)", exact: true }).getByText("Blake").waitFor();
  await layout.goBack();
  await backToGroups.click();
  await captains.waitFor();
  await newGroupTile.click();
  const createGroupDialog = layout.getByRole("dialog");
  await createGroupDialog.getByRole("textbox", { name: "Group name", exact: true }).fill("Special teams");
  await createGroupDialog.getByRole("button", { name: "Save", exact: true }).click();
  await tabs.getByRole("tab", { name: "Group(3)", exact: true }).waitFor();
  await layout.waitForURL("**/roster/groups?group=group-2");
  await layout.goto("http://127.0.0.1:" + server.address().port + "/school/projects/team/roster/groups?read-only");
  await panel.getByText("Program staff can view and manage roster groups.").waitFor();
  assert.equal(await tabs.getByRole("tab", { name: /^Group(?:\(\d+\))?$/ }).count(), 0);
  await layout.close();
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + server.address().port);
  const row = (name) => page.getByRole("row").filter({ has: page.getByText(name, { exact: true }) });
  await page.getByRole("tab", { name: "All players (2)", exact: true }).waitFor();
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await page.getByLabel("Search roster").fill("Alex");
  await page.evaluate(() => window.renameRosterPlayer("a", "Alex Updated"));
  await refresh.click();
  await row("Alex Updated").waitFor();
  assert.equal(await page.getByLabel("Search roster").inputValue(), "Alex");
  await page.evaluate(() => window.renameRosterPlayer("a", "Alex"));
  await refresh.click();
  await page.getByLabel("Search roster").fill("");
  await row("Casey").waitFor();
  assert.equal(await row("Blake").count(), 0);
  assert.equal(await row("Casey").getByText("Active", { exact: true }).count(), 1);
  assert.equal(await page.getByRole("button", { name: "Delete account", exact: true }).count(), 0);
  await page.getByRole("tab", { name: "Join requests (1)", exact: true }).click();
  assert.equal(await refresh.count(), 1);
  assert.equal(await page.getByRole("button", { name: "Edit", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Approve Pending", exact: true }).click();
  await page.getByRole("tab", { name: "Join requests (0)", exact: true }).waitFor();
  const reportIssue = page.getByRole("button", { name: "Report issue", exact: true });
  await page.evaluate(() => {
    window.localReportsOnly = true;
  });
  await reportIssue.click();
  const issue = page.getByRole("dialog", { name: "Report roster issue" });
  const sendReport = issue.getByRole("button", { name: "Send to Kanavio Support", exact: true });
  const reportRequests = () =>
    page.evaluate(() => window.requests.filter((r) => r[0] === "diagnostic").map((r) => r[2]));
  await issue.getByText(/Support sharing is unavailable/).waitFor();
  assert.equal(await sendReport.count(), 0);
  assert.equal(await issue.getByRole("button", { name: "Save locally", exact: true }).isEnabled(), true);
  assert.deepEqual(await reportRequests(), []);
  await issue.getByRole("button", { name: "Close", exact: true }).click();
  await issue.waitFor({ state: "hidden" });
  await page.evaluate(() => {
    window.localReportsOnly = false;
    window.failReportSend = true;
  });
  await reportIssue.click();
  await sendReport.click();
  await issue.getByRole("alert").filter({ hasText: "Your report is saved" }).waitFor();
  await issue.getByText(/LOCAL-FIXTURE/).waitFor();
  await issue.getByRole("button", { name: "Close", exact: true }).click();
  await issue.waitFor({ state: "hidden" });
  await page.evaluate(() => {
    window.failReportSend = false;
  });
  await reportIssue.click();
  await sendReport.click();
  await issue.getByText(/Received by Kanavio/).waitFor();
  const reportBodies = await reportRequests();
  assert.deepEqual(
    reportBodies.map((body) => body.mode),
    ["save", "send", "send"]
  );
  assert.equal(reportBodies[1].operation_id, reportBodies[0].operation_id);
  assert.equal(reportBodies[1].incident_id, "1".repeat(32));
  assert.deepEqual(reportBodies[2], reportBodies[1]);
  await issue.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("tab", { name: "All players (3)", exact: true }).click();
  await row("Pending").getByText("Linked", { exact: true }).waitFor();
  await row("Alex").getByRole("button", { name: "Alex", exact: true }).click();
  const alexDetails = page.getByRole("complementary", { name: "Alex", exact: true });
  await alexDetails.waitFor();
  const rowPhoto = row("Alex").getByRole("img", { name: "Alex", exact: true });
  const detailsPhoto = alexDetails.getByRole("img", { name: "Alex", exact: true });
  assert.equal(await detailsPhoto.getAttribute("src"), await rowPhoto.getAttribute("src"));
  await page.getByRole("button", { name: "Reset password", exact: true }).click();
  const reset = page.getByRole("dialog").filter({ hasText: "Reset password for Alex" });
  assert.match(await reset.innerText(), /replaces any previous code/);
  await reset.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.requests.filter((r) => r[0] === "reset")), []);
  await page.getByRole("button", { name: "Reset password", exact: true }).click();
  await reset.getByRole("button", { name: "Issue reset code", exact: true }).click();
  await page.getByText("KT47-JF6P-KT47-JF6P", { exact: true }).waitFor();
  const resetDialog = page.getByRole("dialog").filter({ hasText: "One-time reset code" });
  const privateReset = resetDialog.locator("[data-support-private]");
  assert.equal(await privateReset.innerText(), "KT47-JF6P-KT47-JF6P");
  if (process.env.RESET_SCREENSHOT)
    await resetDialog.screenshot({ path: process.env.RESET_SCREENSHOT, mask: [privateReset], maskColor: "#101820" });
  await page.getByRole("button", { name: "Done", exact: true }).click();
  assert.equal(await page.getByText("KT47-JF6P-KT47-JF6P", { exact: true }).count(), 0);
  assert.deepEqual(await page.evaluate(() => window.requests.filter((r) => r[0] === "reset")), [
    ["reset", "a", "account-a"],
  ]);
  const statusButtons = alexDetails.getByRole("group", { name: "Roster status" });
  const inactiveStatus = statusButtons.getByRole("button", { name: "inactive", exact: true });
  const activeStatus = statusButtons.getByRole("button", { name: "active", exact: true });
  const confirmInactive = page.getByRole("dialog", { name: "Set player inactive?" });
  const confirmActive = page.getByRole("dialog", { name: "Set player active?" });
  const statusRequests = () => page.evaluate(() => window.requests.filter((r) => r[0] === "patch"));
  await inactiveStatus.click();
  await confirmInactive.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await activeStatus.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await statusRequests(), []);
  await inactiveStatus.click();
  await confirmInactive.getByRole("button", { name: "Set inactive" }).click();
  await confirmInactive.waitFor({ state: "hidden" });
  assert.equal(await inactiveStatus.getAttribute("aria-pressed"), "true");
  await activeStatus.click();
  await confirmActive.getByRole("button", { name: "Set active" }).click();
  await confirmActive.waitFor({ state: "hidden" });
  assert.equal(await activeStatus.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await statusRequests(), [
    ["patch", "a", { status: "inactive" }],
    ["patch", "a", { status: "active" }],
  ]);
  await alexDetails.getByRole("button", { name: "Close player details", exact: true }).click();
  await row("Casey").getByRole("button", { name: "Casey", exact: true }).click();
  const caseyDetails = page.getByRole("complementary", { name: "Casey", exact: true });
  await caseyDetails.getByText("C", { exact: true }).waitFor();
  assert.equal(await caseyDetails.locator("img").count(), 0);
  await caseyDetails.getByRole("button", { name: "Close player details", exact: true }).click();
  await page.evaluate(() => (window.failStatus = true));
  await row("Alex").getByRole("button", { name: "Set inactive", exact: true }).click();
  await page.waitForFunction(() => window.lastToast?.message === "Fixture status failure");
  assert.equal(await row("Alex").count(), 1);
  await page.evaluate(() => (window.failStatus = false));
  await row("Alex").getByRole("button", { name: "Set inactive", exact: true }).click();
  await page.getByRole("tab", { name: "Inactive (2)", exact: true }).click();
  await row("Alex").waitFor();
  assert.equal(await row("Casey").count(), 0);
  await row("Alex").getByRole("button", { name: "Set active", exact: true }).click();
  await page.getByRole("tab", { name: "All players (3)", exact: true }).click();
  await row("Alex").getByRole("button", { name: "Remove from roster", exact: true }).click();
  const removal = page.getByRole("dialog", { name: "Remove from roster", exact: true });
  assert.match(await removal.innerText(), /account and historical coaching cards/);
  await removal.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal((await page.evaluate(() => window.requests.filter((r) => r[0] === "remove"))).length, 0);
  await row("Alex").getByRole("button", { name: "Remove from roster", exact: true }).click();
  await removal.getByRole("button", { name: "Remove from roster", exact: true }).click();
  await page.getByRole("tab", { name: "All players (2)", exact: true }).waitFor();
  assert.equal((await page.evaluate(() => window.requests.filter((r) => r[0] === "account"))).length, 0);
  await page.getByRole("tab", { name: "Event log", exact: true }).click();
  await row("Alex").getByText("Removed", { exact: true }).first().waitFor();
  assert.equal(await page.getByRole("button", { name: "Delete account", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Become admin fixture", exact: true }).click();
  await page.getByRole("tab", { name: "All players (2)", exact: true }).waitFor();
  const linkedRow = row("Casey");
  await linkedRow.getByRole("button", { name: "Remove from roster", exact: true }).waitFor();
  assert.equal(
    await linkedRow.getByRole("button", { name: "Preview account deletion", exact: true }).count(),
    Number(previewEnabled),
    "the roster row must respect the deletion preview flag for workspace admins"
  );
  await page.getByRole("tab", { name: "Event log", exact: true }).click();
  const formerPlayer = row("Former Athlete");
  await formerPlayer.getByRole("button", { name: "Revoke mistaken access", exact: true }).waitFor();
  const previewButton = formerPlayer.getByRole("button", { name: "Preview account deletion", exact: true });
  assert.equal(
    await previewButton.count(),
    Number(previewEnabled),
    "the Event log must respect the deletion preview flag for workspace admins"
  );
  if (!previewEnabled) {
    await formerPlayer.getByText("Linked", { exact: true }).waitFor();
  } else {
    const deletion = page.getByRole("dialog").filter({ hasText: "Account deletion preview" });
    const blockedMessage = "Staff and administrator accounts cannot be deleted from a roster.";
    await page.evaluate((message) => {
      window.previewError = { isAxiosError: true, response: { status: 400, data: [message] } };
    }, blockedMessage);
    await previewButton.click();
    await deletion.getByRole("alert").getByText(blockedMessage, { exact: true }).waitFor();
    assert.equal(await deletion.getByRole("button", { name: "Refresh preview", exact: true }).count(), 0);
    assert.equal(await deletion.getByRole("button", { name: "Delete account", exact: true }).count(), 0);
    await deletion.getByRole("button", { name: "Cancel", exact: true }).click();

    await page.evaluate(() => {
      window.previewError = new Error("Connection lost");
    });
    await previewButton.click();
    await deletion.getByText("The deletion preview could not be loaded.", { exact: true }).waitFor();
    await page.evaluate(() => (window.previewError = null));
    await deletion.getByRole("button", { name: "Refresh preview", exact: true }).click();
    await deletion.getByText("Permanent deletion is disabled.", { exact: true }).waitFor();
    await deletion.getByText("Shared cards kept", { exact: true }).waitFor();
    assert.equal(await deletion.getByRole("button", { name: "Delete account", exact: true }).count(), 0);
    await deletion.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal((await page.evaluate(() => window.requests.filter((r) => r[0] === "account"))).length, 0);
    await page.evaluate(() => (window.allowDelete = true));
    await previewButton.click();
    await deletion.getByRole("button", { name: "Delete account", exact: true }).waitFor();
    assert.equal(await deletion.getByRole("button", { name: "Delete account", exact: true }).isDisabled(), true);
    await deletion.getByRole("checkbox", { name: /I reviewed the impact/ }).check();
    await deletion.getByRole("button", { name: "Delete account", exact: true }).click();
    await row("Former Athlete").getByText("No linked account", { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.requests.filter((r) => r[0] === "account")), [
      ["account", "former", "reviewed-batch"],
    ]);
  }
  await page.getByRole("tab", { name: "Inactive (1)", exact: true }).click();
  await page.getByLabel("Search roster").fill("no match");
  await page.getByText("No players match your search or filters.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("tab", { name: "All players (2)", exact: true }).count(), 1);
  await page.getByLabel("Search roster").fill("");
  await page.getByRole("tab", { name: "All players (2)", exact: true }).click();
  await row("Casey").getByRole("checkbox", { name: "Select Casey", exact: true }).click();
  await page.getByRole("button", { name: "Set selected players inactive", exact: true }).click();
  await page.getByRole("tab", { name: "Inactive (2)", exact: true }).click();
  await row("Casey").waitFor();
  await row("Casey").getByRole("checkbox", { name: "Select Casey", exact: true }).click();
  await page.getByRole("button", { name: "Make selected players active", exact: true }).click();
  await page.getByRole("tab", { name: "Inactive (1)", exact: true }).waitFor();
  await page.getByRole("button", { name: "Empty fixture", exact: true }).click();
  await page.getByText("No players yet. Add player", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "Event log", exact: true }).click();
  await row("Former Athlete").waitFor();
  await page.evaluate(() => (window.failEvents = true));
  await refresh.click();
  await page.getByRole("alert").getByText("Fixture history failure", { exact: true }).waitFor();
  await page.evaluate(() => (window.failEvents = false));
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await row("Former Athlete").waitFor();
  await page.getByRole("button", { name: "Add fixture player", exact: true }).click();
  await page.getByLabel("First name *", { exact: true }).fill("Avery");
  await page.getByLabel("Last name *", { exact: true }).fill("Lee");
  await page.getByLabel("Email (optional)", { exact: true }).fill("avery@example.com");
  await page.getByLabel("Jersey #", { exact: true }).fill("42");
  await page.getByRole("switch", { name: "Add another", exact: true }).click();
  await page.getByRole("button", { name: "Add player", exact: true }).click();
  await page.waitForFunction(() => window.requests.filter((r) => r[0] === "create").length === 1);
  await page.waitForFunction(() => document.getElementById("roster-player-first-name")?.value === "");
  const created = await page.evaluate(() => window.requests.find((r) => r[0] === "create")[1]);
  assert.equal(created.player_name, "Avery Lee");
  assert.equal(created.email, "avery@example.com");
  await page.getByLabel("First name *", { exact: true }).fill("Other");
  await page.getByLabel("Last name *", { exact: true }).fill("Player");
  await page.getByLabel("Jersey #", { exact: true }).fill("42");
  assert.equal(await page.getByRole("button", { name: "Add player", exact: true }).isDisabled(), true);
  await page.getByLabel("Jersey #", { exact: true }).fill("43");
  await page.evaluate(() => (window.failCreate = true));
  await page.getByRole("button", { name: "Add player", exact: true }).click();
  await page
    .getByText("Player could not be saved. Your details are kept; review the error and try again.", { exact: true })
    .waitFor();
  assert.equal(await page.getByLabel("First name *", { exact: true }).inputValue(), "Other");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Add claim fixture", exact: true }).click();
  await page.getByRole("tab", { name: "All players (2)", exact: true }).click();
  await row("Roster Athlete").waitFor();
  await page.getByRole("tab", { name: "Join requests (1)", exact: true }).click();
  await page.getByText("claimant@example.com", { exact: true }).waitFor();
  await page.getByText("Account Name", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  const decline = page.getByRole("dialog", { name: "Decline join request", exact: true });
  assert.match(
    await decline.innerText(),
    /roster entry, email, jersey number and tagging history will remain unchanged/
  );
  await decline.getByRole("button", { name: "Decline request", exact: true }).click();
  await page.getByRole("tab", { name: "Join requests (0)", exact: true }).waitFor();
  await page.getByRole("tab", { name: "All players (2)", exact: true }).click();
  await row("Roster Athlete").getByText("10", { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.requests.filter((r) => r[0] === "decline")), [
    ["decline", "claim"],
  ]);
  await page.getByRole("button", { name: "Add delivery fixture", exact: true }).click();
  await row("Mail Athlete").getByRole("button", { name: "Mail Athlete", exact: true }).click();
  const details = page.getByRole("complementary", { name: "Mail Athlete" });
  await details.getByText("Email failed", { exact: true }).waitFor();
  await details.getByText(/share the team join link/).waitFor();
  await details.getByRole("button", { name: "Resend invitation", exact: true }).click();
  await details.getByText("Email queued", { exact: true }).waitFor();
  assert.equal(await details.getByRole("button", { name: "Resend invitation", exact: true }).isDisabled(), true);
  await page.evaluate(() => window.acceptFixtureEmail());
  await details.getByRole("button", { name: "Refresh status", exact: true }).click();
  await details.getByText("Accepted by mail server", { exact: true }).waitFor();
  await details.getByText("Inbox delivery is not confirmed.", { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.requests.filter((r) => r[0] === "resend")), [["resend", "mail"]]);
  await details.getByRole("button", { name: "Close player details", exact: true }).click();
  await page.getByRole("button", { name: "Add correction fixture" }).click();
  await row("Correction Athlete").getByRole("button", { name: "Correction Athlete", exact: true }).click();
  await page.getByRole("button", { name: "Correct account link", exact: true }).click();
  const correction = page.getByRole("dialog").filter({ hasText: "Correct account link" });
  assert.equal(await correction.getByRole("button", { name: "Confirm correction" }).isDisabled(), true);
  await correction.getByRole("radio", { name: "Revoke access and leave unlinked" }).check();
  await correction.getByRole("button", { name: "Confirm correction" }).click();
  await correction.waitFor({ state: "hidden" });
  await row("Correction Athlete").getByText("Account access revoked", { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.requests.filter((r) => r[0] === "correct")), [
    ["correct", "correction", "wrong-account", null],
  ]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open team admin fixture" }).click();
  await page.getByRole("heading", { name: "Teams and seasons" }).waitFor();
  await page.getByRole("textbox", { name: "Team name" }).fill("Girls Varsity");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("textbox", { name: "Program name" }).fill("Girls Varsity 26-27");
  await page.getByRole("textbox", { name: "Program ID" }).fill("VAR2627");
  await page.getByLabel("Sport", { exact: true }).selectOption("Basketball");
  await page.getByLabel("Season", { exact: true }).selectOption("2026-2027");
  await page.getByLabel("Division", { exact: true }).selectOption("Women");
  await page.getByLabel("Level", { exact: true }).selectOption("Varsity");
  await page.getByRole("button", { name: "Create season" }).click();
  await page.getByRole("heading", { name: "Season staff", exact: true }).first().waitFor();
  const rendered = await page.evaluate(() =>
    [...document.querySelectorAll("h2")]
      .filter((h) => h.textContent === "Season staff")
      .map((h) => h.parentElement.outerHTML.slice(0, 220))
  );
  assert.equal(rendered.length, 1, JSON.stringify(rendered));
  await page.getByLabel("Workspace staff", { exact: true }).selectOption("operator");
  await page.getByLabel("Staff assignment", { exact: true }).selectOption("operator");
  await page.getByLabel("Delegate roster edits", { exact: true }).check();
  await page.getByRole("button", { name: "Save assignment" }).click();
  await page.getByRole("button", { name: "Remove assignment for Operator Fixture" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.requests.filter((r) => r[0] === "assign")), [
    ["assign", "season-1", "operator", { assignment: "operator", manage_roster: true }],
  ]);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: roster lifecycle, Groups tab navigation, team QR preview, guarded account correction, team and season creation, and staff assignment."
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}

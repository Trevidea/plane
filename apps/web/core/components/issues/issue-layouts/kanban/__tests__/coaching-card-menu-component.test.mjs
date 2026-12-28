import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../..");
const require = createRequire(path.join(web, "package.json"));
const { build } = require(process.env.ESBUILD_PACKAGE_PATH || "esbuild");
const mocks = {
  "fixture:state": `export const fixture = { items: [], requests: [], toasts: [], rosterKeys: [], role: "admin", group: "started", transition: null, error: null, updateResponse: {state_id: 's1'} };`,
  "mobx-react": "export const observer = component => component;",
  "next/navigation": "export const useParams = () => ({ workspaceSlug: 'team', projectId: 'program' });",
  "@plane/constants": `export const ARCHIVABLE_STATE_GROUPS = ['completed', 'cancelled']; export const EUserPermissions = { ADMIN: 'admin', MEMBER: 'member' }; export const EUserPermissionsLevel = { PROJECT: 'project' };`,
  "@plane/propel/toast": `import {fixture} from 'fixture:state'; export const TOAST_TYPE = { SUCCESS: 'success', ERROR: 'error' }; export const setToast = toast => fixture.toasts.push(toast);`,
  "@plane/propel/tooltip": `export const Tooltip = ({children}) => children;`,
  "@plane/ui": `import {createElement} from 'react'; import {fixture} from 'fixture:state';
    export const Avatar = ({name,src,size}) => createElement('span', {'data-avatar': name, 'data-src': src, 'data-size':size});
    export const CustomMenu = ({children, ariaLabel, optionsClassName, useCaptureForOutsideClick}) => createElement('nav', {'aria-label': ariaLabel, className: optionsClassName, 'data-capture-outside-click': useCaptureForOutsideClick}, children);
    CustomMenu.MenuItem = ({children, disabled, onClick, className}) => createElement('button', {disabled, onClick, className}, children);
    export const ContextMenu = ({items}) => { fixture.items = items; return null; };
    export const ModalCore = ({children, isOpen}) => isOpen ? createElement('div', {role: 'dialog'}, children) : null;
    export const Button = ({children, variant, size, unstyled, ...props}) => createElement('button', props, children);
    export const CustomSelect = ({children}) => createElement('span', null, children);
    CustomSelect.Option = ({children}) => createElement('span', null, children);
    export const EModalWidth = {LG: 'lg'};`,
  "@headlessui/react": `import {createElement} from 'react'; export const Dialog = {Title: ({children}) => createElement('h2', null, children)};`,
  "@plane/utils": `export const getFileURL = url => url; export const cn = (...values) => values.filter(Boolean).join(' '); export const isDateTimePast = () => false; export const renderFormattedDate = value => value;`,
  "@/components/dropdowns/state/dropdown": `import {createElement} from 'react'; export const StateDropdown = ({value, disabled}) => createElement('button', {disabled}, value);`,
  "@/components/comments/comment-create": `export const CommentCreate = () => null;`,
  "@/hooks/store/use-issues": "export const useIssues = () => ({issues: {}});",
  "../base-list-root": `import {createElement} from 'react'; import {fixture} from 'fixture:state';
    export const BaseListRoot = ({QuickActions, canEditPropertiesBasedOnProject}) => createElement(QuickActions, {
      issue: fixture.listCard, parentRef: {current: null}, readOnly: !canEditPropertiesBasedOnProject('program'),
    });`,
  "@/hooks/store/use-project": `export const useProject = () => ({getProjectIdentifierById: () => 'FB', getProjectById: () => ({sport: 'Football'})});`,
  "@/hooks/store/use-member": `export const useMember = () => ({getUserDetails: () => ({display_name: 'Coach'})});`,
  "@/hooks/use-app-router": `export const useAppRouter = () => ({push: () => {}});`,
  swr: `import {fixture} from 'fixture:state'; export default key => { if(key) fixture.rosterKeys.push(key); return {data: key?.[0] === 'coaching-card-config' ? fixture.config : fixture.roster ?? [], isLoading: false, mutate: async () => {}}; };`,
  "@/hooks/store/use-project-state": `import {fixture} from 'fixture:state'; export const useProjectState = () => ({getProjectStates: () => [], getStateById: () => ({name: 'In Work', group: fixture.group})});`,
  "@/hooks/store/user": `import {fixture} from 'fixture:state'; export const useUserPermissions = () => ({allowPermissions: roles => roles.includes(fixture.role)});`,
  "@/hooks/use-issue-peek-overview-redirection": `import {fixture} from 'fixture:state'; export default () => ({handleRedirection: (slug, issue) => fixture.requests.push({kind: 'open', slug, id: issue.id})});`,
  "@/services/issue/issue.service": `import {fixture} from 'fixture:state'; export class IssueService {
    async updateCoachingCard(slug, project, id, data) { fixture.requests.push({kind: 'update', slug, project, id, data}); if(fixture.error) throw fixture.error; return fixture.updateResponse; }
    async transitionCoachingCard(slug, project, id, stage, reason) { fixture.requests.push({kind: 'transition', slug, project, id, stage, reason}); if(fixture.error) throw fixture.error; }
  }`,
  "@/services/roster.service": `export class RosterService {}`,
  "@/components/issues/issue-detail/sg-event-detail-page/use-card-roster-groups": `export const useCardRosterGroups = () => ({
    groups: [
      {id: 'travel', playerCount: 1, assignment: {roster_group_id: 'travel'}},
      {id: 'position:GUARD', playerCount: 1, assignment: {position_group: 'GUARD'}},
    ],
    isLoading: false,
  });`,
  "@/components/issues/issue-detail/sg-event-detail-page/create-card-group-picker": `import {createElement} from 'react';
    export const CreateCardGroupPicker = ({selectedIds, onChange}) => selectedIds.map(id => createElement('button', {
      key: id, type: 'button', onClick: () => onChange(selectedIds.filter(selected => selected !== id)),
      'aria-label': 'Remove group ' + id,
    }));`,
  "@/components/issues/issue-detail/sg-event-detail-page/create-card-roster-picker": `import {createElement} from 'react'; export const CreateCardRosterPicker = ({players, onChange}) =>
    createElement('div', null,
      createElement('button', {type: 'button', onClick: () => onChange([]), 'aria-label': 'Remove all selected players'}, 'Clear players'),
      createElement('button', {type: 'button', onClick: () => onChange(players.map(p => p.id)), 'aria-label': 'Select visible players'}, 'Select players'));`,
  "../../archive-issue-modal": `export const ArchiveIssueModal = () => null;`,
  "../../delete-issue-modal": `export const DeleteIssueModal = () => null;`,
  "../../issue-detail/issue-activity/helper": `export const useCommentOperations = () => ({});`,
};
const bundle = await build({
  absWorkingDir: web,
  stdin: {
    resolveDir: web,
    contents: `export {fixture} from 'fixture:state';
      export {CoachingCardCells, CoachingCardHeaders} from './core/components/issues/issue-layouts/spreadsheet/coaching-card-columns';
      export {CardRecipients} from './core/components/issues/issue-layouts/list/card-recipients';
      export {ListLayout} from './core/components/issues/issue-layouts/list/roots/project-root';
      export {CoachingCardMenu} from './core/components/issues/issue-layouts/kanban/coaching-card-menu';
      export {CoachingCardActions, AssignmentDialog} from './core/components/issues/issue-layouts/kanban/coaching-card-actions';
      export {CoachingCardFooter} from './core/components/issues/issue-layouts/kanban/coaching-card-footer';
      export {CoachingCardKanbanDetails} from './core/components/issues/issue-layouts/kanban/coaching-card-details';
      export {CoachingCardProperties} from './core/components/issues/peek-overview/coaching-card/properties';
      export {CoachingCardStageContext} from './core/components/issues/issue-layouts/kanban/coaching-card-stage-context';
      export {CoachingCardStageRequestContext} from './core/components/issues/issue-layouts/kanban/coaching-card-stage-request-context';`,
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  jsx: "automatic",
  external: ["react", "react-dom", "react-dom/server"],
  plugins: [
    {
      name: "coaching-menu-boundaries",
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path: specifier }) =>
          mocks[specifier] ? { path: specifier, namespace: "fixture" } : undefined
        );
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: specifier }) => ({
          contents: mocks[specifier],
          loader: "js",
        }));
      },
    },
  ],
});
const compiled = { exports: {} };
new Function("module", "exports", "require", bundle.outputFiles[0].text)(compiled, compiled.exports, require);
const {
  fixture,
  CoachingCardMenu,
  CoachingCardActions,
  AssignmentDialog,
  CoachingCardFooter,
  CoachingCardKanbanDetails,
  CoachingCardProperties,
  CoachingCardStageContext,
  CoachingCardStageRequestContext,
} = compiled.exports;
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const config = {
  sport: "Football",
  initial_stage_id: "s0",
  stages: ["Identified", "Assigned", "In Work", "Ready for Coach Review", "Resolved"].map((name, index) => ({
    id: `s${index}`,
    name,
    order: index,
    abbreviation: name[0],
    allowed_next_stage_ids: [index - 1, index + 1]
      .filter((other) => other >= 0 && other < 5 && !(index === 1 && other === 2))
      .map((other) => `s${other}`),
  })),
};
const issue = {
  id: "card",
  project_id: "program",
  sequence_id: 10,
  state_id: "s2",
  created_at: "2026-10-01",
  coaching_card_data: { priority: "Standard", recipient_ids: ["player"] },
};
const render = (patch = {}, props = {}, component = CoachingCardMenu) =>
  renderToStaticMarkup(
    createElement(
      CoachingCardStageContext.Provider,
      { value: props.config ?? config },
      createElement(
        CoachingCardStageRequestContext.Provider,
        { value: async (_issue, stageId) => (fixture.transition ? { ...fixture.transition, stageId } : null) },
        createElement(component, {
          issue: { ...issue, ...patch },
          parentRef: { current: null },
          handleDelete: async () => {},
          handleArchive: async () => {},
          workspaceSlug: "team",
          projectId: "program",
          config,
          onChanged: () => fixture.requests.push({ kind: "changed" }),
          ...props,
        })
      )
    )
  );
const item = (key) => fixture.items.find((value) => value.key === key);
const settled = () => new Promise((resolve) => setImmediate(resolve));

const withBoardEvents = async (run) => {
  const previous = Object.getOwnPropertyDescriptor(global, "window");
  const target = new EventTarget();
  target.addEventListener("coaching-card-updated", (event) =>
    fixture.requests.push({ kind: "changed", detail: event.detail })
  );
  Object.defineProperty(global, "window", { configurable: true, value: target });
  try {
    await run();
  } finally {
    if (previous) Object.defineProperty(global, "window", previous);
    else delete global.window;
  }
};

beforeEach(() =>
  Object.assign(fixture, {
    items: [],
    requests: [],
    toasts: [],
    rosterKeys: [],
    roster: [],
    role: "admin",
    group: "started",
    transition: null,
    error: null,
    updateResponse: { state_id: "s1" },
  })
);

test("project list provides the card menu with stage actions and program permissions", () => {
  fixture.listCard = { ...issue, work_item_type: "coaching_card" };
  fixture.config = config;
  const markup = renderToStaticMarkup(createElement(compiled.exports.ListLayout));
  assert.match(markup, /Actions for FB-10/);
  assert.deepEqual(fixture.rosterKeys, [["coaching-card-config", "team", "program"]]);
  assert.equal(item("next").disabled, false);
  assert.equal(item("previous").disabled, false);
  fixture.role = "guest";
  renderToStaticMarkup(createElement(compiled.exports.ListLayout));
  assert.equal(item("next").disabled, true);
  assert.ok(item("open"));
});

test("rendered menu has grouped actions, inline icons and current stage header", () => {
  const markup = render();
  assert.match(markup, /Actions for FB-10/);
  assert.match(markup, /<nav[^>]*class="[^"]*bg-custom-background-90/);
  assert.match(markup, /data-capture-outside-click="true"/);
  assert.match(markup, /FB-10.*In Work/);
  assert.match(markup, />movement</);
  assert.match(markup, />lifecycle</);
  assert.match(markup, /Every transition is logged/);
  assert.deepEqual(
    fixture.items.map((value) => value.key),
    ["next", "open", "follow-up", "previous", "raise", "lower", "archive", "delete"]
  );
  assert.equal(item("next").disabled, false);
  assert.equal(item("previous").disabled, false);
});

test("Assigned's automatic menu action stays disabled but reopening remains available", () => {
  assert.match(render({ state_id: "s1" }), /Move to In Work/);
  assert.equal(item("next").disabled, true);
  assert.equal(item("previous").disabled, false);
});

for (const names of [
  ["Identify", "To Review", "Action Required", "In Progress", "Verified"],
  ["Intake", "Delivered", "Seen", "Drill", "Approved"],
]) {
  test(`rendered actions and card status follow roles with ${names[1]} as the assignment label`, () => {
    const roles = ["identified", "assigned", "reviewed", "practice", "verified"];
    const renamed = {
      ...config,
      stages: config.stages.map((stage, index) => ({ ...stage, name: names[index], lifecycle_role: roles[index] })),
    };
    assert.match(render({ state_id: "s0" }, { config: renamed }), /Assign to Player/);
    const menu = render({ state_id: "s1" }, { config: renamed });
    assert.ok(menu.includes(`Move to ${names[2]}`));
    assert.equal(item("next").disabled, true);
    const actions = render({ state_id: "s1" }, { config: renamed }, CoachingCardActions);
    assert.match(actions, /Awaiting player review/);
    assert.doesNotMatch(actions, /Next:/);
    const card = {
      ...issue.coaching_card_data,
      playlists: [],
      summary: {},
      recipients: [{ id: "player", name: "Jordan" }],
      review: { assigned_at: "delivery-date", completed_at: "review-date", viewed_by: {} },
    };
    const footer = render({ state_id: "s1", coaching_card_data: card }, { config: renamed }, CoachingCardFooter);
    assert.match(footer, /Unopened/);
    assert.match(footer, /0 viewed/);
    const delivered = render(
      { state_id: "s1", coaching_card_data: card },
      { cardStageConfig: renamed },
      CoachingCardKanbanDetails
    );
    assert.match(delivered, /Delivered delivery-date/);
    assert.ok(delivered.includes(`title="${names[1]}"`));
    const withoutStageBadge = render(
      { state_id: "s1", coaching_card_data: card },
      { cardStageConfig: renamed, showStageBadge: false },
      CoachingCardKanbanDetails
    );
    assert.ok(!withoutStageBadge.includes(`title="${names[1]}"`));
    assert.match(withoutStageBadge, /Delivered delivery-date/);
    const reviewed = render(
      { state_id: "s2", coaching_card_data: card },
      { cardStageConfig: renamed },
      CoachingCardKanbanDetails
    );
    assert.match(reviewed, /Advanced review-date/);
    assert.match(
      render({ state_id: "s2", coaching_card_data: card }, { config: renamed }, CoachingCardFooter),
      /Reviewed/
    );
    const verified = render(
      { state_id: "s4", coaching_card_data: card, created_at: "2000-01-01" },
      { config: renamed },
      CoachingCardFooter
    );
    assert.doesNotMatch(verified, /days since card creation/);
  });
}

test("read-only and non-coach users retain Open card but cannot mutate", () => {
  for (const props of [{ readOnly: true }, {}]) {
    if (!props.readOnly) fixture.role = "guest";
    render({}, props);
    for (const action of fixture.items.filter((value) => value.key !== "open"))
      assert.equal(action.disabled, true, action.key);
    item("open").action();
    assert.deepEqual(fixture.requests.at(-1), { kind: "open", slug: "team", id: "card" });
  }
});

test("Delete is admin-only in this menu and Archive respects server state groups", () => {
  fixture.role = "member";
  render();
  assert.equal(item("delete").disabled, true);
  assert.equal(item("archive").disabled, true);
  fixture.role = "admin";
  fixture.group = "completed";
  render({ state_id: "s4" });
  assert.equal(item("delete").disabled, false);
  assert.equal(item("archive").disabled, false);
  assert.equal(item("next"), undefined);
});

test("priority limits disable the corresponding menu item", () => {
  render({ coaching_card_data: { priority: "Game Plan Critical" } });
  assert.equal(item("raise").disabled, true);
  assert.equal(item("lower").disabled, false);
  render({ coaching_card_data: { priority: "Developmental" } });
  assert.equal(item("raise").disabled, false);
  assert.equal(item("lower").disabled, true);
});

test("priority action updates coaching metadata, not generic issue priority", async () => {
  fixture.error = new Error("Synthetic rejection");
  render();
  item("raise").action();
  await settled();
  assert.deepEqual(fixture.requests, [
    { kind: "update", slug: "team", project: "program", id: "card", data: { priority: "Game Plan Critical" } },
  ]);
  assert.equal(fixture.toasts.at(-1).title, "Priority update failed");
});

test("successful priority updates notify the existing board refresh lifecycle", async () => {
  await withBoardEvents(async () => {
    render();
    item("lower").action();
    await settled();
    assert.deepEqual(fixture.requests, [
      { kind: "update", slug: "team", project: "program", id: "card", data: { priority: "Developmental" } },
      { kind: "changed", detail: { projectId: "program" } },
    ]);
    assert.equal(fixture.toasts.at(-1).title, "Priority updated");
  });
});

test("cancelled assignment/reopen does not submit a transition", async () => {
  render();
  item("previous").action();
  await settled();
  assert.deepEqual(fixture.requests, []);
});

test("shared stage action forwards the reopen reason and prevents duplicate submissions", async () => {
  fixture.transition = { reason: "Needs more practice" };
  fixture.error = new Error("Synthetic rejection");
  render();
  item("previous").action();
  item("previous").action();
  await settled();
  assert.deepEqual(fixture.requests, [
    { kind: "transition", slug: "team", project: "program", id: "card", stage: "s1", reason: "Needs more practice" },
  ]);
  assert.equal(fixture.toasts.at(-1).title, "Stage change failed");
});

test("successful next-stage actions use the existing transition API and board refresh event", async () => {
  await withBoardEvents(async () => {
    fixture.transition = {};
    render();
    item("next").action();
    await settled();
    assert.deepEqual(fixture.requests, [
      { kind: "transition", slug: "team", project: "program", id: "card", stage: "s3", reason: undefined },
      { kind: "changed", detail: { projectId: "program" } },
    ]);
    assert.equal(fixture.toasts.at(-1).title, "Moved to Ready for Coach Review");
  });
});

test("footers omit stage buttons in every stage", () => {
  for (const stage of config.stages) {
    const markup = render({ state_id: stage.id }, {}, CoachingCardActions);
    assert.doesNotMatch(markup, /Next:|Move to|Choose coaching card stage|Choose stage|Move card|ListFilter/);
  }
});

test("first-stage cards expose recipient editing without restoring the Next Assigned button", () => {
  for (const recipient_ids of [[], ["player"]]) {
    const markup = render(
      { state_id: "s0", coaching_card_data: { ...issue.coaching_card_data, recipient_ids } },
      {},
      CoachingCardActions
    );
    assert.match(markup, /<button/);
    assert.doesNotMatch(markup, /Next: Assigned|Assign to Player/);
  }
});

test("renamed first-stage cards retain recipient editing without a forward footer action", () => {
  const renamedConfig = {
    ...config,
    stages: config.stages.map((stage) => (stage.id === "s0" ? { ...stage, name: "Film Tagged" } : stage)),
  };
  const markup = render({ state_id: "s0" }, { config: renamedConfig }, CoachingCardActions);
  assert.match(markup, /<button/);
  assert.doesNotMatch(markup, /Next: Assigned/);
});

test("recipient editing is visible only in the first two card menus and footers", () => {
  for (const stage of config.stages) {
    const allowed = stage.order < 2;
    const menu = render({ state_id: stage.id });
    assert.equal(Boolean(item("recipients")), allowed, stage.name);
    assert.equal(menu.includes("Edit recipients"), allowed, stage.name);
    const footer = render({ state_id: stage.id }, {}, CoachingCardActions);
    assert.equal(footer.includes("lucide-users-round"), allowed, stage.name);
  }
});

test("details retain recipient names but omit editing controls after the second stage", () => {
  for (const stage of config.stages) {
    const markup = render(
      { state_id: stage.id, coaching_card_data: { recipients: [{ id: "player", name: "Jordan" }] } },
      { onAssign: () => {}, onSave: async () => {} },
      CoachingCardProperties
    );
    assert.match(markup, /Jordan/);
    assert.equal(markup.includes("Edit recipients"), stage.order < 2, stage.name);
  }
});

test("forbidden assignment dialogs render nothing and do not load the roster", () => {
  for (const state_id of ["s2", "s3", "s4", "unknown"]) {
    assert.equal(render({ state_id }, { onClose: () => {} }, AssignmentDialog), "");
  }
  assert.deepEqual(fixture.rosterKeys, []);
});

const withDialogDOM = async (run) => {
  const { JSDOM } = require(process.env.JSDOM_PACKAGE_PATH || "jsdom");
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  const previousGlobals = new Map();
  for (const name of ["window", "document", "navigator", "HTMLElement", "Event", "CustomEvent"]) {
    previousGlobals.set(name, Object.getOwnPropertyDescriptor(global, name));
    Object.defineProperty(global, name, { configurable: true, writable: true, value: dom.window[name] });
  }
  previousGlobals.set("IS_REACT_ACT_ENVIRONMENT", Object.getOwnPropertyDescriptor(global, "IS_REACT_ACT_ENVIRONMENT"));
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = require("react-dom/client");
  const { act } = require("react");
  const root = createRoot(dom.window.document.getElementById("root"));
  try {
    await run({ dom, root, act });
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [name, descriptor] of previousGlobals) {
      if (descriptor) Object.defineProperty(global, name, descriptor);
      else delete global[name];
    }
  }
};

test("recipient stack shows three program avatars, remaining count and all player names", () => {
  const recipients = ["Sam", "Chris", "Pat", "Lee", "Kim", "Jess"].map((name) => ({ id: name, name }));
  fixture.roster = [
    { id: "Sam", program_id: "program", player_name: "Sam", account_avatar_url: "/sam.png" },
    { id: "Chris", program_id: "other", account_avatar_url: "/foreign.png" },
  ];
  const stack = (players) =>
    render(
      { coaching_card_data: { recipients: players, recipient_ids: players.map((p) => p.id) } },
      {},
      compiled.exports.CardRecipients
    );
  const markup = stack(recipients);
  assert.equal(markup.match(/data-avatar=/g)?.length, 3);
  assert.match(markup, /data-size="20"/);
  assert.match(markup, /sam.png/);
  assert.doesNotMatch(markup, /foreign.png/);
  assert.match(markup, /Sam, Chris, Pat, Lee, Kim, Jess/);
  assert.match(markup, />\+3</);
  assert.match(stack(recipients.slice(0, 4)), />\+1</);
  assert.doesNotMatch(stack(recipients.slice(0, 3)), />\+\d/);
  assert.match(stack([]), /Assign players/);
});

test("list plus button sends to additional linked players only in To Review", async () => {
  const player = { program_id: "program", status: "active", user: "linked" };
  fixture.roster = [
    { ...player, id: "player" },
    { ...player, id: "extra" },
    { ...player, id: "second", status: "injured" },
    { ...player, id: "pending", registration_status: "pending" },
    { ...player, id: "other", program_id: "foreign" },
    { ...player, id: "unlinked", user: null },
  ];
  await withDialogDOM(async ({ dom, root, act }) => {
    const stages = config.stages.map((stage, index) => ({
      ...stage,
      name: ["Identify", "To Review", "Action Required", "In Progress", "Verified"][index],
      lifecycle_role: ["identified", "assigned", "reviewed", "practice", "verified"][index],
    }));
    const row = (readOnly, state_id = "s1") =>
      createElement(
        CoachingCardStageContext.Provider,
        { value: { ...config, stages } },
        createElement(compiled.exports.CardRecipients, {
          workspaceSlug: "team",
          readOnly,
          issue: { ...issue, state_id },
        })
      );
    const find = (selector) => dom.window.document.querySelector(selector);
    const send = '[aria-label="Send card to more players"]';
    for (const stage of stages.filter((entry) => entry.id !== "s1")) {
      await act(async () => root.render(row(false, stage.id)));
      assert.equal(find(send), null, stage.name);
    }
    await act(async () => root.render(row(true)));
    assert.equal(find(send), null);
    await act(async () => root.render(row(false)));
    await act(async () => find(send).click());
    await act(async () => root.render(row(false, "s2")));
    assert.equal(find('[role="dialog"]'), null);
    await act(async () => root.render(row(false)));
    assert.equal(find('[role="dialog"]'), null);
    await act(async () => find(send).click());
    assert.equal(find('button[type="submit"]').disabled, true);
    await act(async () => find('[aria-label="Select visible players"]').click());
    await act(async () => find('button[type="submit"]').click());
    assert.deepEqual(fixture.requests, [
      { kind: "update", slug: "team", project: "program", id: "card", data: { add_player_ids: ["extra", "second"] } },
    ]);
    assert.equal(find('[role="dialog"]'), null);
  });
});

test("list assignment sends multiple linked players from this program through the card API", async () => {
  const player = { program_id: "program", status: "active", user: "account" };
  fixture.roster = [
    { ...player, id: "one" },
    { ...player, id: "two", status: "injured", user: "second" },
    { ...player, id: "inactive", status: "inactive" },
    { ...player, id: "unlinked", user: null },
    { ...player, id: "foreign", program_id: "other" },
  ];
  await withDialogDOM(async ({ dom, root, act }) => {
    const row = (state_id, readOnly = false) =>
      createElement(
        CoachingCardStageContext.Provider,
        { value: config },
        createElement(compiled.exports.CardRecipients, {
          workspaceSlug: "team",
          readOnly,
          issue: { ...issue, state_id, coaching_card_data: { recipient_ids: [] } },
        })
      );
    const click = async (selector) => act(async () => dom.window.document.querySelector(selector).click());
    for (const locked of [row("s2"), row("s0", true)]) {
      await act(async () => root.render(locked));
      await click("button");
      assert.equal(dom.window.document.querySelector('[role="dialog"]'), null);
    }
    await act(async () => root.render(row("s0")));
    await click("button");
    await click('[aria-label="Select visible players"]');
    await click('button[type="submit"]');
    assert.deepEqual(fixture.requests, [
      { kind: "update", slug: "team", project: "program", id: "card", data: { player_ids: ["one", "two"] } },
    ]);
    assert.equal(dom.window.document.querySelector('[role="dialog"]'), null);
  });
});

test("an open recipient dialog closes when the card advances beyond Assigned", async () => {
  await withDialogDOM(async ({ dom, root, act }) => {
    let closed = 0;
    const props = { config, workspaceSlug: "team", projectId: "program", onChanged: () => {}, onClose: () => closed++ };
    await act(async () =>
      root.render(createElement(AssignmentDialog, { ...props, issue: { ...issue, state_id: "s1" } }))
    );
    assert.ok(dom.window.document.querySelector('[role="dialog"]'));
    assert.equal(closed, 0);
    fixture.rosterKeys = [];
    await act(async () =>
      root.render(createElement(AssignmentDialog, { ...props, issue: { ...issue, state_id: "s2" } }))
    );
    assert.equal(dom.window.document.querySelector('[role="dialog"]'), null);
    assert.equal(closed, 1);
    assert.deepEqual(fixture.rosterKeys, []);
    assert.deepEqual(fixture.requests, []);
  });
});

test("editing group recipients opens with all saved groups and saves the remaining selection", async () => {
  await withDialogDOM(async ({ dom, root, act }) => {
    const groupIssue = {
      ...issue,
      state_id: "s1",
      coaching_card_data: {
        recipient_ids: ["player"],
        recipient_groups: [
          { id: "travel", name: "Travel Squad" },
          { id: "position:GUARD", name: "Guard", position_group: "Guard" },
        ],
      },
    };
    await act(async () =>
      root.render(
        createElement(AssignmentDialog, {
          config,
          issue: groupIssue,
          workspaceSlug: "team",
          projectId: "program",
          onClose: () => {},
          onChanged: () => {},
        })
      )
    );
    assert.ok(dom.window.document.querySelector('[aria-label="Remove group position:GUARD"]'));
    const save = dom.window.document.querySelector('button[type="submit"]');
    assert.equal(save.disabled, true);
    await act(async () => dom.window.document.querySelector('[aria-label="Remove group travel"]').click());
    assert.equal(save.disabled, false);
    await act(async () => save.click());
    assert.deepEqual(fixture.requests, [
      {
        kind: "update",
        slug: "team",
        project: "program",
        id: "card",
        data: { recipient_groups: [{ position_group: "GUARD" }] },
      },
    ]);
  });
});

for (const initialName of ["Identified", "Film Tagged"]) {
  test(`removing the last player saves once and reports the server move to ${initialName}`, async () => {
    fixture.updateResponse = { state_id: "s0" };
    await withDialogDOM(async ({ dom, root, act }) => {
      await act(async () =>
        root.render(
          createElement(AssignmentDialog, {
            issue: { ...issue, state_id: "s1" },
            config: {
              ...config,
              stages: config.stages.map((stage) => (stage.id === "s0" ? { ...stage, name: initialName } : stage)),
            },
            workspaceSlug: "team",
            projectId: "program",
            onClose: () => fixture.requests.push({ kind: "closed" }),
            onChanged: () => fixture.requests.push({ kind: "changed" }),
          })
        )
      );
      await act(async () => dom.window.document.querySelector('[aria-label="Remove all selected players"]').click());
      assert.ok(
        dom.window.document.body.textContent.includes(
          `Removing all recipients will move this card back to ${initialName}.`
        )
      );
      assert.equal(dom.window.document.querySelector('button[type="submit"]').disabled, false);
      await act(async () =>
        dom.window.document
          .querySelector("form")
          .dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }))
      );
      assert.deepEqual(fixture.requests, [
        { kind: "update", slug: "team", project: "program", id: "card", data: { player_ids: [] } },
        { kind: "closed" },
        { kind: "changed" },
      ]);
      assert.equal(fixture.toasts.at(-1).message, `Card moved to ${initialName}.`);
      assert.doesNotMatch(dom.window.document.body.textContent, /Reopen|reason is required/i);
    });
  });
}

test("failed empty-recipient saves keep the dialog open and do not notify board refresh", async () => {
  fixture.error = { detail: "Could not save this card." };
  await withDialogDOM(async ({ dom, root, act }) => {
    await act(async () =>
      root.render(
        createElement(AssignmentDialog, {
          issue: { ...issue, state_id: "s1" },
          config,
          workspaceSlug: "team",
          projectId: "program",
          onClose: () => fixture.requests.push({ kind: "closed" }),
          onChanged: () => fixture.requests.push({ kind: "changed" }),
        })
      )
    );
    await act(async () => dom.window.document.querySelector('[aria-label="Remove all selected players"]').click());
    await act(async () =>
      dom.window.document
        .querySelector("form")
        .dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }))
    );
    assert.deepEqual(fixture.requests, [
      { kind: "update", slug: "team", project: "program", id: "card", data: { player_ids: [] } },
    ]);
    assert.equal(dom.window.document.querySelector('[role="alert"]').textContent, "Could not save this card.");
    assert.equal(dom.window.document.querySelector('button[type="submit"]').disabled, false);
    assert.deepEqual(fixture.toasts, []);
  });
});

test("cancelling after clearing the selection never submits assignments or a stage change", async () => {
  await withDialogDOM(async ({ dom, root, act }) => {
    await act(async () =>
      root.render(
        createElement(AssignmentDialog, {
          issue: { ...issue, state_id: "s1" },
          config,
          workspaceSlug: "team",
          projectId: "program",
          onClose: () => fixture.requests.push({ kind: "closed" }),
          onChanged: () => fixture.requests.push({ kind: "changed" }),
        })
      )
    );
    await act(async () => dom.window.document.querySelector('[aria-label="Remove all selected players"]').click());
    const cancel = [...dom.window.document.querySelectorAll("button")].find(
      (button) => button.textContent === "Cancel"
    );
    await act(async () => cancel.click());
    assert.deepEqual(fixture.requests, [{ kind: "closed" }]);
    assert.deepEqual(fixture.toasts, []);
  });
});

test("first-stage assignment remains available in the card menu", () => {
  const markup = render({ state_id: "s0" });
  assert.match(markup, /Assign to Player/);
  assert.equal(item("next").disabled, false);
  assert.equal(item("previous"), undefined);
  assert.doesNotMatch(markup, /Move back to/);
});

test("last-stage menus omit No next stage while retaining the previous-stage action", () => {
  const markup = render({ state_id: "s4" });
  assert.equal(item("next"), undefined);
  assert.equal(item("previous").disabled, false);
  assert.match(markup, /Move back to Ready for Coach Review/);
  assert.doesNotMatch(markup, /No next stage/);
});

test("unknown stages omit both unavailable transition placeholders", () => {
  const markup = render({ state_id: "unknown" });
  assert.equal(item("next"), undefined);
  assert.equal(item("previous"), undefined);
  assert.doesNotMatch(markup, /No next stage|Stage unavailable|Move back to -/);
  assert.ok(item("open"));
});

test("spreadsheet columns use card priority, linked roster, source and clips", () => {
  const headers = renderToStaticMarkup(createElement(compiled.exports.CoachingCardHeaders));
  const cells = render(
    {
      state_id: "s1",
      priority: "urgent",
      coaching_card_data: {
        ...issue.coaching_card_data,
        card_type: "Correction",
        source_issue: { name: "Season opener" },
        playlists: [{ clips: [{}] }, { clips: [{}, {}] }],
        metadata: { season: "2026-27" },
      },
    },
    {},
    compiled.exports.CoachingCardCells
  );
  assert.equal((headers.match(/<th /g) ?? []).length, (cells.match(/<td /g) ?? []).length);
  assert.doesNotMatch(headers, /Assignees|Labels|Start date|Start Time|Due date/);
  assert.match(cells, /Correction/);
  assert.match(cells, /Standard/);
  assert.doesNotMatch(cells, /urgent/);
  assert.match(cells, /Send card to more players/);
  assert.match(cells, />3<\/td>/);
  assert.match(cells, /Season opener/);
  assert.match(cells, /2026-27/);
});

import assert from "node:assert/strict";
import test from "node:test";

// Node's type-stripping test runner requires explicit TypeScript extensions.
// @ts-expect-error See comment above.
import { isIssueVisibleInLayout } from "./issue-layout-visibility.ts";

test("Service Gateway issues are visible only in calendar", () => {
  const eventIssue = { sg_event_id: 1234 };

  assert.equal(isIssueVisibleInLayout(eventIssue, "calendar"), true);
  assert.equal(isIssueVisibleInLayout(eventIssue, "kanban"), false);
  assert.equal(isIssueVisibleInLayout(eventIssue, "list"), false);
  assert.equal(isIssueVisibleInLayout(eventIssue, "spreadsheet"), false);
  assert.equal(isIssueVisibleInLayout(eventIssue, "gantt_chart"), false);
});

test("regular issues are excluded from calendar and retained in other layouts", () => {
  for (const sgEventId of [null, undefined, ""]) {
    const regularIssue = { sg_event_id: sgEventId };

    assert.equal(isIssueVisibleInLayout(regularIssue, "calendar"), false);
    assert.equal(isIssueVisibleInLayout(regularIssue, "kanban"), true);
  }
});

test("issues remain visible while a layout has not been initialized", () => {
  assert.equal(isIssueVisibleInLayout({ sg_event_id: 1234 }, undefined), true);
});

test("explicit work item types determine visibility independently of gateway sync", () => {
  for (const work_item_type of ["task", "coaching_card", "scheduled_event"] as const) {
    const issue = { work_item_type, sg_event_id: null };
    assert.equal(isIssueVisibleInLayout(issue, "calendar"), work_item_type === "scheduled_event");
    assert.equal(isIssueVisibleInLayout(issue, "list"), work_item_type !== "scheduled_event");
  }
});

test("tasks with start dates appear in both calendar and work items", () => {
  const task = { work_item_type: "task", start_date: "2026-12-18" } as const;
  assert.equal(isIssueVisibleInLayout(task, "calendar"), true);
  assert.equal(isIssueVisibleInLayout(task, "list"), true);
  assert.equal(isIssueVisibleInLayout({ ...task, start_date: null }, "calendar"), false);
  assert.equal(isIssueVisibleInLayout({ ...task, work_item_type: "coaching_card" }, "calendar"), false);
});

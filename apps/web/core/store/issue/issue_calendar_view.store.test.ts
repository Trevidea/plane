import assert from "node:assert/strict";
import test from "node:test";
import { EStartOfTheWeek } from "@plane/types";
// @ts-expect-error Node's type-stripping test runner requires the source extension.
import { CalendarStore } from "./issue_calendar_view.store.ts";
import type { IIssueRootStore } from "./root.store";

function calendar(startOfWeek: EStartOfTheWeek) {
  const userProfile = { data: { start_of_the_week: startOfWeek } };
  return new CalendarStore({ rootStore: { user: { userProfile } } } as IIssueRootStore);
}

test("Week follows local Sunday midnight and includes all seven dates across New Year", () => {
  const store = calendar(EStartOfTheWeek.SUNDAY);
  store.setSelectedDate(new Date(2026, 11, 27));
  assert.deepEqual(store.getStartAndEndDate("week"), { startDate: "2026-12-27", endDate: "2027-01-02" });
  assert.equal(Object.keys(store.allDaysOfActiveWeek ?? {}).length, 7);
  store.setSelectedDate(new Date(2027, 0, 3));
  assert.deepEqual(store.getStartAndEndDate("week"), { startDate: "2027-01-03", endDate: "2027-01-09" });
});

test("Week respects the profile's Monday start and shares the selected date with Month and Day", () => {
  const store = calendar(EStartOfTheWeek.MONDAY);
  const date = new Date(2027, 0, 1);
  store.setSelectedDate(date);
  assert.deepEqual(store.getStartAndEndDate("week"), { startDate: "2026-12-28", endDate: "2027-01-03" });
  assert.ok(store.allDaysOfActiveWeek?.["2027-01-01"]);
  assert.deepEqual(store.getStartAndEndDate("month"), { startDate: "2026-12-28", endDate: "2027-01-31" });
  assert.equal(store.selectedDate, date);
});

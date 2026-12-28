import assert from "node:assert/strict";
import test from "node:test";
import { getDraftIssues } from "../draft-validation.ts";

const neutral = { units: [], positions: [] };
const preset = {
  units: [{ id: "offense", categories: ["Sets"] }],
  positions: [{ id: "1", label: "Point guard" }],
};
const fields = (content, config, hasDiagram) => getDraftIssues(content, config, hasDiagram).map(({ field }) => field);

test("an empty or whitespace-only draft reports specific missing fields", () => {
  assert.deepEqual(fields({ basics: { name: " ", unit: " " } }, neutral, false), [
    "name",
    "unit",
    "diagram",
    "add-position",
  ]);
});

test("preset basics require a recognized unit and its category", () => {
  const content = { basics: { name: "Horns Flare" }, assignments: [{ position: "1", job: "Initiate" }] };
  assert.deepEqual(fields({ ...content, basics: { ...content.basics, unit: "other" } }, preset, true), ["unit"]);
  assert.deepEqual(fields({ ...content, basics: { ...content.basics, unit: "offense" } }, preset, true), ["category"]);
});

test("sport-neutral positions reject blanks, duplicates, and whitespace-only jobs", () => {
  const basics = { name: "Quick Slant", unit: "Offense" };
  const assignments = [
    { position: "QB", job: "Read the safety" },
    { position: " qb ", job: " " },
    { position: " ", not_in_play: true },
  ];
  assert.deepEqual(fields({ basics, assignments }, neutral, true), ["position-2", "position-1", "job-1"]);
});

test("a play needs one participating position but does not need optional sections", () => {
  const basics = { name: "Quick Slant", unit: "Offense" };
  const assignments = [{ position: "QB", not_in_play: true }];
  assert.deepEqual(fields({ basics, assignments }, neutral, true), ["participation-0"]);
  assignments.push({ position: "WR", job: "Run the slant" });
  assert.deepEqual(fields({ basics, assignments }, neutral, true), []);
});

test("started optional rows are checked without making blank rows required", () => {
  const content = {
    basics: { name: "Quick Slant", unit: "Offense" },
    assignments: [{ position: "QB", job: "Read the safety" }],
    sequence: [
      { id: "blank", text: "" },
      { id: "illustrated", text: " " },
    ],
    counters: [{}, { if_they: "Switch" }, { we: "Slip the screen" }, { if_they: "Blitz", we: "Check down" }],
  };
  assert.deepEqual(
    getDraftIssues(content, neutral, true, ["illustrated"]).map(({ field, step }) => [field, step]),
    [
      ["step-text-1", 3],
      ["counter-we-1", 3],
      ["counter-if-2", 3],
    ]
  );
});

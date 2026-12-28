import type { PlaybookConfig, PlayDraftContent } from "@/services/playbook.service";

export type DraftField =
  | "name"
  | "unit"
  | "category"
  | "diagram"
  | "add-position"
  | `${"position" | "job" | "participation" | "step-text" | "counter-if" | "counter-we"}-${number}`;

type DraftIssue = { step: 0 | 1 | 2 | 3; field: DraftField; message: string };

export function getDraftIssues(
  { basics = {}, assignments = [], counters = [], sequence = [] }: PlayDraftContent,
  config: PlaybookConfig,
  hasDiagram: boolean,
  illustratedSteps: string[] = []
) {
  const issues: DraftIssue[] = [];
  const unit = config.units.find(({ id }) => id === basics.unit);
  if (!basics.name?.trim()) issues.push({ step: 0, field: "name", message: "Enter a play name." });
  if (!basics.unit?.trim() || (config.units.length && !unit)) {
    issues.push({ step: 0, field: "unit", message: config.units.length ? "Choose a unit." : "Enter a unit." });
  } else if (unit?.categories.length && !unit.categories.includes(basics.category || "")) {
    issues.push({ step: 0, field: "category", message: "Choose a category for the selected unit." });
  }
  if (!hasDiagram) issues.push({ step: 1, field: "diagram", message: "Add a diagram and select Use diagram." });

  const positions = assignments.map(({ position }) => position?.trim().toLowerCase() || "");
  const unnamed = positions.findIndex((position) => !position);
  const duplicate = positions.findIndex((position, index) => position && positions.indexOf(position) !== index);
  const missingJob = assignments.findIndex((row) => !row.not_in_play && !row.job?.trim());
  if (unnamed >= 0)
    issues.push({ step: 2, field: `position-${unnamed}`, message: `Enter a name for position ${unnamed + 1}.` });
  if (duplicate >= 0) {
    issues.push({ step: 2, field: `position-${duplicate}`, message: `Give position ${duplicate + 1} a unique name.` });
  }
  if (!assignments.length) {
    issues.push({ step: 2, field: "add-position", message: "Add at least one position." });
  } else if (assignments.every((row) => row.not_in_play)) {
    issues.push({ step: 2, field: "participation-0", message: "Include at least one position in the play." });
  } else if (missingJob >= 0) {
    const label = config.positions[missingJob]?.label || `position ${missingJob + 1}`;
    issues.push({ step: 2, field: `job-${missingJob}`, message: `Give ${label} a job or mark it Not in this play.` });
  }
  sequence.forEach((row, index) => {
    if (typeof row !== "string" && illustratedSteps.includes(row.id) && !row.text.trim()) {
      issues.push({
        step: 3,
        field: `step-text-${index}`,
        message: `Describe sequence step ${index + 1} or remove its diagram.`,
      });
    }
  });
  counters.forEach((row, index) => {
    const condition = Boolean(row.if_they?.trim());
    if (condition !== Boolean(row.we?.trim())) {
      issues.push({
        step: 3,
        field: `${condition ? "counter-we" : "counter-if"}-${index}`,
        message: `Complete both fields for counter ${index + 1} or remove it.`,
      });
    }
  });
  return issues;
}

import type { PlayAssignmentStatus, ProgramAddress } from "@/services/playbook.service";

export type PlayAssignmentFilters = { assignment?: string; status?: PlayAssignmentStatus; play?: string };

export const programPagesPath = ({ workspaceSlug, projectId }: ProgramAddress) =>
  `/${workspaceSlug}/projects/${projectId}/pages`;

export const programWorkItemsPath = ({ workspaceSlug, projectId }: ProgramAddress) =>
  `/${workspaceSlug}/projects/${projectId}/issues`;

export const playAssignmentsPath = (
  address: ProgramAddress,
  options: PlayAssignmentFilters & { page?: number } = {}
) => {
  const query = new URLSearchParams({ view: "play-assignments" });
  if (options.assignment) query.set("assignment", options.assignment);
  if (options.status && options.status !== "active") query.set("status", options.status);
  if (options.play) query.set("play", options.play);
  if (options.page && options.page > 1) query.set("page", String(options.page));
  return `${programWorkItemsPath(address)}?${query}`;
};

export const playbookDetailPath = (
  address: ProgramAddress,
  kind: "draft" | "play" | "copy",
  id: string,
  action?: "assign" | "edit"
) => {
  const query = new URLSearchParams({ [kind]: id });
  if (kind === "play" && action) query.set("action", action);
  return `${programPagesPath(address)}/playbook?${query}`;
};

export const publishedPlayPath = (address: ProgramAddress, id: string, filters: PlayAssignmentFilters) => {
  const query = new URLSearchParams({ copy: id });
  if (filters.status === "archived") query.set("fromStatus", filters.status);
  if (filters.assignment) query.set("fromAssignment", filters.assignment);
  if (filters.play) query.set("fromPlay", filters.play);
  return `${programPagesPath(address)}/playbook?${query}`;
};

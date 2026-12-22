import type { ProgramAddress } from "@/services/playbook.service";

export const programPagesPath = ({ workspaceSlug, projectId }: ProgramAddress) =>
  `/${workspaceSlug}/projects/${projectId}/pages`;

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

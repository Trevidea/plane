import type { TCoachingCardData, TCoachingCardStageConfig } from "@plane/types";

export const getCoachingCardGroupName = (card: TCoachingCardData | null | undefined) =>
  card?.recipient_groups?.map((group) => group.name).join(", ") || card?.roster_group?.name || card?.position_group;

export const canEditCoachingCardRecipients = (
  config: TCoachingCardStageConfig | undefined,
  stageId: string | null | undefined
) => {
  const stage = config?.stages.find((entry) => entry.id === stageId);
  if (!stage || !config) return false;
  const hasEarlyStageRoles = config.stages.some(
    (entry) => entry.lifecycle_role === "identified" || entry.lifecycle_role === "assigned"
  );
  if (stage.lifecycle_role || hasEarlyStageRoles)
    return stage.lifecycle_role === "identified" || stage.lifecycle_role === "assigned";
  // Older programs have no role metadata; use their configured lifecycle order.
  return [...config.stages]
    .sort((a, b) => a.order - b.order)
    .slice(0, 2)
    .some((entry) => entry.id === stageId);
};

export const getRecipientAssignmentStage = (config: TCoachingCardStageConfig | undefined) => {
  const stages = config?.stages ?? [];
  // Match assigned_stage_id for older programs without lifecycle roles.
  return stages.some((stage) => stage.lifecycle_role)
    ? stages.find((stage) => stage.lifecycle_role === "assigned")
    : stages.find((stage) => stage.name.toLowerCase() === "assigned");
};

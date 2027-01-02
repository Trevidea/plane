import { useTranslation } from "@plane/i18n";
import type { TIssue, TIssuePriorities } from "@plane/types";
import { useIsTeamActivity } from "./event-filters";

const priorityStyles: Record<TIssuePriorities, { color: string; background: string }> = {
  urgent: { color: "text-red-600", background: "bg-red-600/20 hover:bg-red-600/25" },
  high: { color: "text-orange-500", background: "bg-orange-500/20 hover:bg-orange-500/25" },
  medium: { color: "text-yellow-500", background: "bg-yellow-500/20 hover:bg-yellow-500/25" },
  low: { color: "text-custom-primary-100", background: "bg-custom-primary-100/20 hover:bg-custom-primary-100/25" },
  none: { color: "text-custom-text-300", background: "bg-custom-text-300/20 hover:bg-custom-text-300/25" },
};

export function useTaskPriority(issue: Pick<TIssue, "work_item_type" | "priority"> | null | undefined) {
  const { t } = useTranslation();
  const isTeamActivity = useIsTeamActivity();
  if (!isTeamActivity || issue?.work_item_type !== "task") return null;

  const priority = issue.priority ?? "none";
  const name = priority === "none" ? t("common.none") : t(`issue.priority.${priority}`);
  return { priority, label: `${t("common.priority")} · ${name}`, ...priorityStyles[priority] };
}

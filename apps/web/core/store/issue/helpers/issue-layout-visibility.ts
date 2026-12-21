import type { TIssue } from "@plane/types";

type TIssueWithServiceGatewayEvent = {
  start_date?: string | null;
  work_item_type?: TIssue["work_item_type"];
  sg_event_id?: string | number | null;
};

export const hasServiceGatewayEvent = (issue: TIssueWithServiceGatewayEvent): boolean =>
  issue.sg_event_id !== null && issue.sg_event_id !== undefined && String(issue.sg_event_id).trim().length > 0;

export const isIssueVisibleInLayout = (issue: TIssueWithServiceGatewayEvent, layout: string | undefined): boolean => {
  if (!layout) return true;

  if (issue.work_item_type === "task") return layout !== "calendar" || !!issue.start_date;

  // Older cached issues may only have the gateway ID.
  const isEvent = issue.work_item_type ? issue.work_item_type === "scheduled_event" : hasServiceGatewayEvent(issue);
  return isEvent === (layout === "calendar");
};

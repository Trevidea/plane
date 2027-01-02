"use client";

/* eslint-disable react/display-name */
import { useState, useRef, forwardRef } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
// plane helpers
import { useOutsideClickDetector } from "@plane/hooks";
import { PriorityIcon } from "@plane/propel/icons";
// types
import { Tooltip } from "@plane/propel/tooltip";
import type { TIssue } from "@plane/types";
// ui
import { ControlLink } from "@plane/ui";
import { cn, generateWorkItemLink } from "@plane/utils";
// helpers
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useIssues } from "@/hooks/store/use-issues";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { useIssueStoreType } from "@/hooks/use-issue-layout-store";
import useIssuePeekOverviewRedirection from "@/hooks/use-issue-peek-overview-redirection";
import { usePlatformOS } from "@/hooks/use-platform-os";
// plane web components
import { IssueIdentifier } from "@/plane-web/components/issues/issue-details/issue-identifier";
// local components
import type { TRenderQuickActions } from "../list/list-view-types";
import { ACTIVITY_TYPES } from "./activity-types";
import type { CalendarStoreType } from "./base-calendar-root";
import { formatCalendarIssueDateTime } from "./calendar-time";
import { getCalendarCardTextLayout } from "./card-layout";
import { useIsTeamActivity } from "./event-filters";
import { useTaskPriority } from "./use-task-priority";

type Props = {
  issue: TIssue;
  quickActions: TRenderQuickActions;
  isDragging?: boolean;
  isEpic?: boolean;
};

export const CalendarIssueBlock = observer(
  forwardRef<HTMLAnchorElement, Props>((props, ref) => {
    const { issue, quickActions, isDragging = false, isEpic = false } = props;
    // states
    const [isMenuActive, setIsMenuActive] = useState(false);
    // refs
    const blockRef = useRef(null);
    const menuActionRef = useRef<HTMLDivElement | null>(null);
    // hooks
    const { workspaceSlug } = useParams();
    const { getProjectStates } = useProjectState();
    const { getIsIssuePeeked } = useIssueDetail();
    const { handleRedirection } = useIssuePeekOverviewRedirection(isEpic);
    const { isMobile } = usePlatformOS();
    const storeType = useIssueStoreType() as CalendarStoreType;
    const { issuesFilter } = useIssues(storeType);
    const { getProjectIdentifierById } = useProject();

    const isTeamActivity = useIsTeamActivity();
    const taskPriority = useTaskPriority(issue);
    const activity = ACTIVITY_TYPES[issue.work_item_type === "task" ? "task" : "scheduled_event"];
    const stateColor = getProjectStates(issue?.project_id)?.find((state) => state?.id == issue?.state_id)?.color || "";
    const projectIdentifier = getProjectIdentifierById(issue?.project_id);

    // handlers
    const handleIssuePeekOverview = (issue: TIssue) => handleRedirection(workspaceSlug.toString(), issue, isMobile);

    useOutsideClickDetector(menuActionRef, () => setIsMenuActive(false));

    const customActionButton = (
      <div
        ref={menuActionRef}
        className={`w-full cursor-pointer rounded p-1 text-custom-sidebar-text-400 hover:bg-custom-background-80 ${
          isMenuActive ? "bg-custom-background-80 text-custom-text-100" : "text-custom-text-200"
        }`}
        onClick={() => setIsMenuActive(!isMenuActive)}
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </div>
    );

    const isMenuActionRefAboveScreenBottom =
      menuActionRef?.current && menuActionRef?.current?.getBoundingClientRect().bottom < window.innerHeight - 220;

    const placement = isMenuActionRefAboveScreenBottom ? "bottom-end" : "top-end";

    const workItemLink = generateWorkItemLink({
      workspaceSlug: workspaceSlug?.toString(),
      projectId: issue?.project_id,
      issueId: issue?.id,
      projectIdentifier,
      sequenceId: issue?.sequence_id,
      isEpic,
      isArchived: !!issue?.archived_at,
    });
    const scheduleLabel = formatCalendarIssueDateTime(issue.start_date, issue.start_time);
    const textLayout = getCalendarCardTextLayout();

    return (
      <ControlLink
        id={`issue-${issue.id}`}
        href={workItemLink}
        onClick={() => handleIssuePeekOverview(issue)}
        className="block w-full text-sm text-custom-text-100 rounded border-b md:border-[1px] border-custom-border-200 hover:border-custom-border-400"
        disabled={!!issue?.tempId || isMobile}
        ref={ref}
      >
        <>
          {issue?.tempId !== undefined && (
            <div className="absolute left-0 top-0 z-[99999] h-full w-full animate-pulse bg-custom-background-100/20" />
          )}

          <div
            ref={blockRef}
            className={cn(
              "group/calendar-block flex h-10 w-full items-center justify-between gap-1.5 rounded md:px-1 px-4 py-1",
              taskPriority?.background,
              {
                "bg-custom-background-90 shadow-custom-shadow-rg border-custom-primary-100": isDragging,
                "bg-custom-background-100 hover:bg-custom-background-90": !isDragging && !taskPriority,
                "border border-custom-primary-70 hover:border-custom-primary-70": getIsIssuePeeked(issue.id),
              }
            )}
          >
            <div className="flex h-full min-w-0 flex-1 items-center gap-1.5">
              <span
                className={cn(
                  "h-full w-0.5 flex-shrink-0 rounded",
                  isTeamActivity && (taskPriority?.color ?? activity.color)
                )}
                style={{ backgroundColor: isTeamActivity ? "currentColor" : stateColor }}
              />
              <div className="flex min-w-0 flex-1 flex-col justify-center">
                <div className="flex min-w-0 items-center gap-1.5">
                  {isTeamActivity && (
                    <activity.icon
                      className={cn("size-3.5 shrink-0", activity.color)}
                      role="img"
                      aria-label={activity.label}
                    />
                  )}
                  {issue.project_id && (
                    <div className={textLayout.identifier}>
                      <IssueIdentifier
                        issueId={issue.id}
                        projectId={issue.project_id}
                        textContainerClassName="text-sm md:text-xs text-custom-text-300"
                        displayProperties={issuesFilter?.issueFilters?.displayProperties}
                      />
                    </div>
                  )}
                  <Tooltip tooltipContent={issue.name} isMobile={isMobile}>
                    <div className={cn(textLayout.title, "text-sm font-medium md:font-normal md:text-xs")}>
                      {issue.name}
                    </div>
                  </Tooltip>
                </div>
                {(scheduleLabel || taskPriority) && (
                  <div className="flex min-w-0 items-center gap-1">
                    <span
                      className={cn(
                        "truncate text-[10px] leading-3",
                        taskPriority ? "text-custom-text-200" : "text-custom-text-300"
                      )}
                    >
                      {scheduleLabel}
                    </span>
                    {taskPriority && (
                      <Tooltip tooltipContent={taskPriority.label} isMobile={isMobile}>
                        <span className="ml-auto flex shrink-0" role="img" aria-label={taskPriority.label}>
                          <PriorityIcon priority={taskPriority.priority} size={14} />
                        </span>
                      </Tooltip>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div
              className={cn("flex-shrink-0 size-5", {
                "hidden group-hover/calendar-block:block": !isMobile,
                block: isMenuActive,
              })}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              {quickActions({
                issue,
                parentRef: blockRef,
                customActionButton,
                placement,
              })}
            </div>
          </div>
        </>
      </ControlLink>
    );
  })
);

CalendarIssueBlock.displayName = "CalendarIssueBlock";

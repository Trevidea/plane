"use client";

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// ui
import { PriorityIcon } from "@plane/propel/icons";
import { Tooltip } from "@plane/propel/tooltip";
import { ControlLink } from "@plane/ui";
import { cn, findTotalDaysInRange, generateWorkItemLink } from "@plane/utils";
// components
import { SIDEBAR_WIDTH } from "@/components/gantt-chart/constants";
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
//
import { IssueStats } from "@/plane-web/components/issues/issue-layouts/issue-stats";
import { ACTIVITY_TYPES } from "../calendar/activity-types";
import { useIsTeamActivity } from "../calendar/event-filters";
import { useTaskPriority } from "../calendar/use-task-priority";
import { getBlockViewDetails } from "../utils";
import type { GanttStoreType } from "./base-gantt-root";

type Props = {
  issueId: string;
  isEpic?: boolean;
};

export const IssueGanttBlock: React.FC<Props> = observer((props) => {
  const { issueId, isEpic } = props;
  // router
  const { workspaceSlug: routerWorkspaceSlug } = useParams();
  const workspaceSlug = routerWorkspaceSlug?.toString();
  // store hooks
  const { getProjectStates } = useProjectState();
  const {
    issue: { getIssueById },
  } = useIssueDetail();
  // hooks
  const { isMobile } = usePlatformOS();
  const { handleRedirection } = useIssuePeekOverviewRedirection(isEpic);

  // derived values
  const issueDetails = getIssueById(issueId);
  const taskPriority = useTaskPriority(issueDetails);
  const blockColor = taskPriority
    ? "currentColor"
    : issueDetails &&
      getProjectStates(issueDetails.project_id)?.find((state) => state.id === issueDetails.state_id)?.color;
  const { message, blockStyle } = getBlockViewDetails(issueDetails, blockColor ?? "");

  const handleIssuePeekOverview = () => handleRedirection(workspaceSlug, issueDetails, isMobile);

  const duration = findTotalDaysInRange(issueDetails?.start_date, issueDetails?.target_date) || 0;

  return (
    <Tooltip
      isMobile={isMobile}
      tooltipContent={
        <div className="space-y-1">
          <h5>{issueDetails?.name}</h5>
          {taskPriority && <div>{taskPriority.label}</div>}
          <div>{message}</div>
        </div>
      }
      position="top-start"
      disabled={!message}
    >
      <div
        id={`issue-${issueId}`}
        className={cn("relative flex h-full w-full cursor-pointer items-center rounded", taskPriority?.color)}
        style={blockStyle}
        onClick={handleIssuePeekOverview}
      >
        <div
          className={cn(
            "absolute inset-0 rounded",
            taskPriority ? "left-[3px] rounded-l-none bg-custom-background-100/80" : "bg-custom-background-100/50"
          )}
        />
        <div
          className={cn(
            "sticky flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden py-1 text-sm text-custom-text-100",
            taskPriority ? "px-[min(10px,10%)]" : "px-2.5"
          )}
          style={{ left: `${SIDEBAR_WIDTH}px` }}
        >
          {taskPriority && (
            <>
              <PriorityIcon priority={taskPriority.priority} size={16} />
              <span className="sr-only">{taskPriority.label}</span>
            </>
          )}
          <span className="truncate">{issueDetails?.name}</span>
        </div>
        {isEpic && (
          <IssueStats
            issueId={issueId}
            className="sticky mx-2 font-medium text-custom-text-100 overflow-hidden truncate w-auto justify-end flex-shrink-0"
            showProgressText={duration >= 2}
          />
        )}
      </div>
    </Tooltip>
  );
});

// rendering issues on gantt sidebar
export const IssueGanttSidebarBlock: React.FC<Props> = observer((props) => {
  const { issueId, isEpic = false } = props;
  // router
  const { workspaceSlug: routerWorkspaceSlug } = useParams();
  const workspaceSlug = routerWorkspaceSlug?.toString();
  // store hooks
  const {
    issue: { getIssueById },
  } = useIssueDetail();
  const { isMobile } = usePlatformOS();
  const storeType = useIssueStoreType() as GanttStoreType;
  const { issuesFilter } = useIssues(storeType);
  const { getProjectIdentifierById } = useProject();

  // handlers
  const { handleRedirection } = useIssuePeekOverviewRedirection(isEpic);

  // derived values
  const issueDetails = getIssueById(issueId);
  const projectIdentifier = getProjectIdentifierById(issueDetails?.project_id);
  const activity = useIsTeamActivity()
    ? ACTIVITY_TYPES[issueDetails?.work_item_type === "task" ? "task" : "scheduled_event"]
    : undefined;

  const handleIssuePeekOverview = (e: any) => {
    e.stopPropagation(true);
    e.preventDefault();
    handleRedirection(workspaceSlug, issueDetails, isMobile);
  };

  const workItemLink = generateWorkItemLink({
    workspaceSlug,
    projectId: issueDetails?.project_id,
    issueId,
    projectIdentifier,
    sequenceId: issueDetails?.sequence_id,
    isEpic,
  });

  return (
    <ControlLink
      id={`issue-${issueId}`}
      href={workItemLink}
      onClick={handleIssuePeekOverview}
      className="line-clamp-1 w-full cursor-pointer text-sm text-custom-text-100"
      disabled={!!issueDetails?.tempId}
    >
      <div className="relative flex h-full w-full cursor-pointer items-center gap-2">
        {activity && <activity.icon aria-label={activity.label} className={`size-3.5 shrink-0 ${activity.color}`} />}
        {issueDetails?.project_id && (
          <IssueIdentifier
            issueId={issueDetails.id}
            projectId={issueDetails.project_id}
            textContainerClassName="text-xs text-custom-text-300"
            displayProperties={issuesFilter?.issueFilters?.displayProperties}
          />
        )}
        <Tooltip tooltipContent={issueDetails?.name} isMobile={isMobile}>
          <span className="flex-grow truncate text-sm font-medium">{issueDetails?.name}</span>
        </Tooltip>
      </div>
    </ControlLink>
  );
});

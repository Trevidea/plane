"use client";

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams } from "next/navigation";

// icons
import { CalendarDays, CheckSquare, ChevronDown, Circle, ExternalLink } from "lucide-react";
import { Menu } from "@headlessui/react";
// plane imports
import {
  EUserPermissions,
  EUserPermissionsLevel,
  SPACE_BASE_PATH,
  SPACE_BASE_URL,
  WORK_ITEM_TRACKER_ELEMENTS,
  EProjectFeatureKey,
} from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import { Tooltip } from "@plane/propel/tooltip";
import { EIssueLayoutTypes, EIssuesStoreType } from "@plane/types";
import { Breadcrumbs, Header } from "@plane/ui";
// components
import { CountChip } from "@/components/common/count-chip";
import { HeaderFilters } from "@/components/issues/filters";
import { EventFilters, useTasksEnabled } from "@/components/issues/issue-layouts/calendar/event-filters";
import { LayoutSelection } from "@/components/issues/issue-layouts/filters/header/layout-selection";
import { CreateUpdateIssueModal } from "@/components/issues/issue-modal/modal";
// helpers
// hooks
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useIssues } from "@/hooks/store/use-issues";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import { usePlatformOS } from "@/hooks/use-platform-os";
// plane web
import { CommonProjectBreadcrumbs } from "../breadcrumbs/common";

type IssuesHeaderProps = { teamActivity?: boolean; playAssignments?: boolean };

export const IssuesHeader = observer(({ teamActivity = false, playAssignments = false }: IssuesHeaderProps) => {
  // router
  const router = useAppRouter();
  const { workspaceSlug, projectId } = useParams() as { workspaceSlug: string; projectId: string };
  // store hooks
  const {
    issues: { getGroupIssueCount },
    issuesFilter,
  } = useIssues(EIssuesStoreType.PROJECT);
  // i18n
  const { t } = useTranslation();

  const { currentProjectDetails, loader } = useProject();

  const { toggleCreateIssueModal } = useCommandPalette();
  const tasksEnabled = useTasksEnabled();
  const [isTaskOpen, setIsTaskOpen] = useState(false);
  const { allowPermissions } = useUserPermissions();
  const { isMobile } = usePlatformOS();

  const SPACE_APP_URL = (SPACE_BASE_URL.trim() === "" ? window.location.origin : SPACE_BASE_URL) + SPACE_BASE_PATH;
  const publishedURL = `${SPACE_APP_URL}/issues/${currentProjectDetails?.anchor}`;

  const issuesCount = teamActivity || playAssignments ? undefined : getGroupIssueCount(undefined, undefined, false);
  const isCoachingBoard = Boolean(currentProjectDetails?.sport?.trim());
  const canUserCreateIssue = allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.PROJECT
  );

  return (
    <Header>
      <Header.LeftItem className={teamActivity ? "min-w-0 overflow-hidden" : undefined}>
        <div className="flex items-center gap-2.5">
          <Breadcrumbs onBack={() => router.back()} isLoading={loader === "init-loader"} className="flex-grow-0">
            <CommonProjectBreadcrumbs
              workspaceSlug={workspaceSlug?.toString()}
              projectId={projectId?.toString()}
              featureKey={teamActivity ? EProjectFeatureKey.TEAM_ACTIVITY : EProjectFeatureKey.WORK_ITEMS}
              isLast
            />
          </Breadcrumbs>
          {issuesCount && issuesCount > 0 ? (
            <Tooltip
              isMobile={isMobile}
              tooltipContent={`There are ${issuesCount} ${
                isCoachingBoard
                  ? issuesCount > 1
                    ? "coaching cards"
                    : "coaching card"
                  : issuesCount > 1
                    ? "work items"
                    : "work item"
              } in this program`}
              position="bottom"
            >
              <CountChip count={issuesCount} />
            </Tooltip>
          ) : null}
        </div>
        {!teamActivity && !playAssignments && currentProjectDetails?.anchor ? (
          <Link
            prefetch={false}
            href={publishedURL}
            className="group flex items-center gap-1.5 rounded bg-custom-primary-100/10 px-2.5 py-1 text-xs font-medium text-custom-primary-100"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Circle className="h-1.5 w-1.5 fill-custom-primary-100" strokeWidth={2} />
            {t("workspace_projects.network.public.title")}
            <ExternalLink className="hidden h-3 w-3 group-hover:block" strokeWidth={2} />
          </Link>
        ) : (
          <></>
        )}
      </Header.LeftItem>
      <Header.RightItem className={teamActivity ? "shrink-0 items-center" : undefined}>
        {teamActivity ? (
          <>
            <LayoutSelection
              layouts={[EIssueLayoutTypes.CALENDAR, EIssueLayoutTypes.GANTT]}
              selectedLayout={issuesFilter.isActivityTimeline ? EIssueLayoutTypes.GANTT : EIssueLayoutTypes.CALENDAR}
              onChange={(layout) => issuesFilter.setTeamActivityProject(projectId, layout === EIssueLayoutTypes.GANTT)}
            />
            <EventFilters />
          </>
        ) : !playAssignments ? (
          <div className="hidden gap-3 md:flex">
            <HeaderFilters
              projectId={projectId}
              currentProjectDetails={currentProjectDetails}
              workspaceSlug={workspaceSlug}
              canUserCreateIssue={canUserCreateIssue}
            />
          </div>
        ) : null}
        {teamActivity && canUserCreateIssue && !tasksEnabled && (
          <Button
            size="sm"
            onClick={() => toggleCreateIssueModal(true, EIssuesStoreType.PROJECT)}
            data-ph-element={WORK_ITEM_TRACKER_ELEMENTS.HEADER_ADD_BUTTON.WORK_ITEMS}
          >
            Add scheduled event
          </Button>
        )}
        {teamActivity && canUserCreateIssue && tasksEnabled && (
          <>
            <Menu as="div" className="relative">
              <Menu.Button
                as={Button}
                size="sm"
                appendIcon={<ChevronDown />}
                data-ph-element={WORK_ITEM_TRACKER_ELEMENTS.HEADER_ADD_BUTTON.WORK_ITEMS}
              >
                Add
              </Menu.Button>
              <Menu.Items className="absolute right-0 top-full z-30 mt-1 w-52 rounded border border-custom-border-200 bg-custom-background-100 p-1 shadow-custom-shadow-rg focus:outline-none">
                {[
                  {
                    label: "Add scheduled event",
                    icon: CalendarDays,
                    onClick: () => toggleCreateIssueModal(true, EIssuesStoreType.PROJECT),
                  },
                  { label: "Add task", icon: CheckSquare, onClick: () => setIsTaskOpen(true) },
                ].map(({ label, icon: Icon, onClick }) => (
                  <Menu.Item key={label}>
                    {({ active }) => (
                      <button
                        type="button"
                        className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-custom-text-200 ${active ? "bg-custom-background-80" : ""}`}
                        onClick={onClick}
                      >
                        <Icon className="size-3.5" />
                        {label}
                      </button>
                    )}
                  </Menu.Item>
                ))}
              </Menu.Items>
            </Menu>
            {isTaskOpen && (
              <CreateUpdateIssueModal
                isOpen={isTaskOpen}
                onClose={() => setIsTaskOpen(false)}
                storeType={EIssuesStoreType.PROJECT}
                data={{ project_id: projectId, work_item_type: "task" }}
                modalTitle="Create new task"
                withDraftIssueWrapper={false}
              />
            )}
          </>
        )}
      </Header.RightItem>
    </Header>
  );
});

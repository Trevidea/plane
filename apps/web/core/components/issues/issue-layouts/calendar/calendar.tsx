"use client";

import { useEffect, useState } from "react";
import { autoScrollForElements } from "@atlaskit/pragmatic-drag-and-drop-auto-scroll/element";
import { observer } from "mobx-react";
// plane constants
import type { TSupportedFilterTypeForUpdate } from "@plane/constants";
// types
import type {
  TGroupedIssues,
  TIssue,
  TIssueMap,
  TPaginationData,
  TCalendarLayouts,
  TSupportedFilterForUpdate,
} from "@plane/types";
import { EIssuesStoreType, EIssueLayoutTypes } from "@plane/types";
// ui
import { Spinner } from "@plane/ui";
import { renderFormattedPayloadDate, cn } from "@plane/utils";
// constants
import { MONTHS_LIST } from "@/constants/calendar";
// hooks
import { useIssues } from "@/hooks/store/use-issues";
import useSize from "@/hooks/use-window-size";
// store
import type { IProjectEpicsFilter } from "@/plane-web/store/issue/epic";
import type { ICycleIssuesFilter } from "@/store/issue/cycle";
import type { ICalendarStore } from "@/store/issue/issue_calendar_view.store";
import type { IModuleIssuesFilter } from "@/store/issue/module";
import type { IProjectIssuesFilter } from "@/store/issue/project";
import type { IProjectViewIssuesFilter } from "@/store/issue/project-views";
// local
import { IssueLayoutHOC } from "../issue-layout-HOC";
import type { TRenderQuickActions } from "../list/list-view-types";
import { CalendarDayHeader } from "./day-header";
import { DayView } from "./day-view";
import { CalendarHeader } from "./header";
import { CalendarIssueBlocks } from "./issue-blocks";
import { CalendarWeekDays } from "./week-days";
import { CalendarWeekHeader } from "./week-header";

type Props = {
  issuesFilterStore:
    | IProjectIssuesFilter
    | IModuleIssuesFilter
    | ICycleIssuesFilter
    | IProjectViewIssuesFilter
    | IProjectEpicsFilter;
  issues: TIssueMap | undefined;
  groupedIssueIds: TGroupedIssues;
  layout: TCalendarLayouts;
  showWeekends: boolean;
  issueCalendarView: ICalendarStore;
  loadMoreIssues: (dateString: string) => void;
  getPaginationData: (groupId: string | undefined) => TPaginationData | undefined;
  getGroupIssueCount: (groupId: string | undefined) => number | undefined;
  quickAddCallback?: (projectId: string | null | undefined, data: TIssue) => Promise<TIssue | undefined>;
  quickActions: TRenderQuickActions;
  handleDragAndDrop: (
    issueId: string | undefined,
    issueProjectId: string | undefined,
    sourceDate: string | undefined,
    destinationDate: string | undefined
  ) => Promise<void>;
  addIssuesToView?: (issueIds: string[]) => Promise<unknown>;
  readOnly?: boolean;
  updateFilters?: (
    projectId: string,
    filterType: TSupportedFilterTypeForUpdate,
    filters: TSupportedFilterForUpdate
  ) => Promise<void>;
  canEditProperties: (projectId: string | undefined) => boolean;
  isEpic?: boolean;
};

export const CalendarChart: React.FC<Props> = observer((props) => {
  const {
    issuesFilterStore,
    issues,
    groupedIssueIds,
    layout,
    showWeekends,
    issueCalendarView,
    loadMoreIssues,
    handleDragAndDrop,
    quickActions,
    quickAddCallback,
    addIssuesToView,
    getPaginationData,
    getGroupIssueCount,
    updateFilters,
    canEditProperties,
    readOnly = false,
    isEpic = false,
  } = props;

  const { selectedDate, setSelectedDate } = issueCalendarView;

  const [scrollContainer, setScrollContainer] = useState<HTMLDivElement | null>(null);

  // store hooks
  const {
    issues: { viewFlags },
  } = useIssues(EIssuesStoreType.PROJECT);

  const [windowWidth] = useSize();

  const { enableIssueCreation, enableQuickAdd } = viewFlags || {};

  const weeks = layout === "week" ? [issueCalendarView.allDaysOfActiveWeek] : issueCalendarView.allWeeksOfActiveMonth;
  const formattedDatePayload = renderFormattedPayloadDate(selectedDate) ?? undefined;

  useEffect(() => {
    if (scrollContainer) return autoScrollForElements({ element: scrollContainer });
  }, [scrollContainer]);

  if (!formattedDatePayload)
    return (
      <div className="grid h-full w-full place-items-center">
        <Spinner />
      </div>
    );

  const issueIdList = groupedIssueIds ? groupedIssueIds[formattedDatePayload] : [];

  return (
    <>
      <div className="flex h-full w-full flex-col overflow-hidden">
        <CalendarHeader issuesFilterStore={issuesFilterStore} updateFilters={updateFilters} />

        <IssueLayoutHOC layout={EIssueLayoutTypes.CALENDAR}>
          <div
            className={cn("flex md:h-full w-full flex-col overflow-y-auto", {
              "vertical-scrollbar scrollbar-lg": windowWidth > 768,
            })}
            ref={setScrollContainer}
          >
            {/* SHOW WEEK HEADER ONLY ON MONTH/WEEK */}
            {layout !== "day" && <CalendarWeekHeader isLoading={!issues} showWeekends={showWeekends} />}

            {/* SHOW DAY HEADER ONLY ON DAY VIEW */}
            {layout === "day" && (
              <CalendarDayHeader date={selectedDate} isLoading={!issues} onChangeDate={setSelectedDate} />
            )}

            <div className="h-full w-full">
              {layout !== "day" && (
                <div className="grid h-full w-full grid-cols-1 divide-y-[0.5px] divide-custom-border-200">
                  {weeks.map((week, weekIndex) => (
                    <CalendarWeekDays
                      selectedDate={selectedDate}
                      setSelectedDate={setSelectedDate}
                      handleDragAndDrop={handleDragAndDrop}
                      issuesFilterStore={issuesFilterStore}
                      key={weekIndex}
                      week={week}
                      issues={issues}
                      groupedIssueIds={groupedIssueIds}
                      loadMoreIssues={loadMoreIssues}
                      getPaginationData={getPaginationData}
                      getGroupIssueCount={getGroupIssueCount}
                      enableQuickIssueCreate={enableQuickAdd}
                      disableIssueCreation={!enableIssueCreation}
                      quickActions={quickActions}
                      quickAddCallback={quickAddCallback}
                      addIssuesToView={addIssuesToView}
                      readOnly={readOnly}
                      canEditProperties={canEditProperties}
                      isEpic={isEpic}
                    />
                  ))}
                </div>
              )}

              {layout === "day" && (
                <div className="h-full w-full">
                  <DayView
                    date={selectedDate}
                    issues={issues}
                    groupedIssueIds={groupedIssueIds}
                    loadMoreIssues={loadMoreIssues}
                    getPaginationData={getPaginationData}
                    getGroupIssueCount={getGroupIssueCount}
                    quickActions={quickActions}
                    enableQuickIssueCreate={enableQuickAdd}
                    disableIssueCreation={!enableIssueCreation}
                    quickAddCallback={quickAddCallback}
                    addIssuesToView={addIssuesToView}
                    readOnly={readOnly}
                    canEditProperties={canEditProperties}
                    handleDragAndDrop={handleDragAndDrop}
                    isEpic={isEpic}
                  />
                </div>
              )}
            </div>
          </div>
        </IssueLayoutHOC>

        {/* mobile view */}
        <div className="md:hidden">
          <p className="p-4 text-xl font-semibold">
            {`${selectedDate.getDate()} ${
              MONTHS_LIST[selectedDate.getMonth() + 1].title
            }, ${selectedDate.getFullYear()}`}
          </p>
          <CalendarIssueBlocks
            date={selectedDate}
            issueIdList={issueIdList}
            quickActions={quickActions}
            loadMoreIssues={loadMoreIssues}
            getPaginationData={getPaginationData}
            getGroupIssueCount={getGroupIssueCount}
            enableQuickIssueCreate={enableQuickAdd}
            disableIssueCreation={!enableIssueCreation}
            quickAddCallback={quickAddCallback}
            addIssuesToView={addIssuesToView}
            readOnly={readOnly}
            canEditProperties={canEditProperties}
            isDragDisabled
            isMobileView
            isEpic={isEpic}
          />
        </div>
      </div>
    </>
  );
});

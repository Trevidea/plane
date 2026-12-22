"use client";

import React from "react";
import { observer } from "mobx-react";
import {
  Calendar,
  CalendarClock,
  Clock,
  Handshake,
  SignalIcon,
  Tag,
  Triangle,
  Users,
  User,
  Volleyball,
} from "lucide-react";
// i18n
import { useTranslation } from "@plane/i18n";
import { CycleIcon, DoubleCircleIcon, ModuleIcon } from "@plane/propel/icons";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { TIssue } from "@plane/types";
// ui
import { getDate, isDateTimePast, isDateTimePastWithOverrides, renderFormattedPayloadDate } from "@plane/utils";
// components
import { CategoryDropdown } from "@/components/dropdowns/category-property";
import { DateDropdown } from "@/components/dropdowns/date";
import { EstimateDropdown } from "@/components/dropdowns/estimate";
import LevelDropdown from "@/components/dropdowns/level-property";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
// import { PriorityDropdown } from "@/components/dropdowns/priority";
import { ProgramDropdown } from "@/components/dropdowns/program-property";
import SportDropdown from "@/components/dropdowns/sport-property";
import { StateDropdown } from "@/components/dropdowns/state/dropdown";

import { TimeDropdown } from "@/components/dropdowns/time-picker";
// hooks
import { YearRangeDropdown } from "@/components/dropdowns/year-property";
import { getEventDateError } from "@/helpers/event-date-error";
import { parseOppositionTeam, serializeOppositionTeam } from "@/helpers/opposition-team";
import { useProjectEstimates } from "@/hooks/store/estimates";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useProject } from "@/hooks/store/use-project";
// plane web components
// components
import { WorkItemAdditionalSidebarProperties } from "@/plane-web/components/issues/issue-details/additional-properties";
// import { IssueParentSelectRoot } from "@/plane-web/components/issues/issue-details/parent-select-root";
import OppositionTeamProperty from "@/plane-web/components/issues/issue-details/opposition-team-property";
import { IssueWorklogProperty } from "@/plane-web/components/issues/worklog/property";
import { IssueCycleSelect } from "./cycle-select";
// import { IssueLabel } from "./label";
import { IssueModuleSelect } from "./module-select";
import type { TIssueOperations } from "./root";
import { TaskProperties } from "./task-properties";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  issueOperations: TIssueOperations;
  isEditable: boolean;
};

export const IssueDetailsSidebar: React.FC<Props> = observer((props) => {
  const { t } = useTranslation();
  const { workspaceSlug, projectId, issueId, issueOperations, isEditable } = props;
  // store hooks
  const { getProjectById } = useProject();
  const { areEstimateEnabledByProjectId } = useProjectEstimates();
  const {
    issue: { getIssueById },
  } = useIssueDetail();
  const issue = getIssueById(issueId);
  if (!issue) return <></>;

  const isTask = issue.work_item_type === "task";

  // derived values
  const projectDetails = getProjectById(issue.project_id);

  const maxDate = issue.target_date ? getDate(issue.target_date) : null;
  maxDate?.setDate(maxDate.getDate());
  const isEventDetailsReadOnly = !isEditable || issue.category === "Coaching Card";
  const isDateTimeLocked = isEventDetailsReadOnly || isDateTimePast(issue.start_date, issue.start_time);
  const projectSport = projectDetails?.sport?.trim() || null;
  const issueSport = issue.sport?.trim() || null;
  const shouldShowSportField = !!projectSport || !!issueSport;
  const isSportLocked = isEventDetailsReadOnly || !!projectSport;

  const handleEventDetailsUpdate = (data: Partial<TIssue>) => {
    if (isEventDetailsReadOnly) return;
    return issueOperations.update(workspaceSlug, projectId, issueId, data);
  };

  const handleDateTimeUpdate = (data: Partial<TIssue>) => {
    if (isDateTimeLocked) return;
    if (
      isDateTimePastWithOverrides({
        currentDateValue: issue.start_date,
        currentTimeValue: issue.start_time,
        nextDateValue: data.start_date,
        nextTimeValue: data.start_time,
      })
    ) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: t("error"),
        message: `${isTask ? "Task" : "Event"} date and time cannot be earlier than the current time.`,
      });
      return;
    }

    return handleEventDetailsUpdate(data)?.catch((error) => {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: t("error"),
        message: getEventDateError(error) ?? t("issue_could_not_be_updated"),
      });
    });
  };

  return (
    <>
      <div className="flex items-center h-full w-full flex-col divide-y-2 divide-custom-border-200 overflow-hidden">
        <div className="h-full w-full overflow-y-auto px-6">
          {/* <h5 className="mt-6 text-sm font-medium">{t("common.properties")}</h5> */}
          <h5 className="mt-6 text-sm font-medium">{isTask ? "Task Details" : "Scheduled Event Details"}</h5>
          {/* TODO: render properties using a common component */}
          <div className={`mb-2 mt-3 space-y-2.5 ${!isEditable ? "opacity-60" : ""}`}>
            <div className="flex h-8 items-center gap-2">
              <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                <DoubleCircleIcon className="h-4 w-4 flex-shrink-0" />
                <span>{t("common.state")}</span>
              </div>
              <StateDropdown
                value={issue?.state_id}
                onChange={(val) => issueOperations.update(workspaceSlug, projectId, issueId, { state_id: val })}
                projectId={projectId?.toString() ?? ""}
                disabled={!isEditable}
                buttonVariant="transparent-with-text"
                className="group w-3/5 flex-grow"
                buttonContainerClassName="w-full text-left"
                buttonClassName="text-sm"
                dropdownArrow
                dropdownArrowClassName="h-3.5 w-3.5 hidden group-hover:inline"
              />
            </div>

            {!isTask && (
              <>
                {/* Season Field */}

                <div className="flex h-8 items-center gap-2">
                  <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                    <Calendar className="h-4 w-4 flex-shrink-0" />
                    <span>{t("year_field")}</span>
                  </div>
                  <YearRangeDropdown
                    value={issue?.year}
                    disabled
                    placeholder="Not set"
                    buttonVariant="transparent-with-text"
                    className="group w-3/5 flex-grow"
                    buttonContainerClassName="w-full text-left"
                    buttonClassName="text-sm"
                    hideIcon
                    clearIconClassName="h-3 w-3 hidden group-hover:inline"
                  />
                </div>

                {/* category field */}
                <div className="flex h-8 items-center gap-2">
                  <div className=" flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                    <Tag className="h-4 w-4 flex-shrink-0" />
                    <span>{t("category_field")}</span>
                  </div>
                  <CategoryDropdown
                    value={issue?.category}
                    onChange={(val) => {
                      handleEventDetailsUpdate({ category: val });
                    }}
                    disabled={isEventDetailsReadOnly}
                    placeholder={t("add_category")}
                    buttonVariant="transparent-with-text"
                    className="group w-3/5 flex-grow"
                    buttonContainerClassName="w-full text-left"
                    buttonClassName="text-sm"
                    hideIcon
                    clearIconClassName="h-3 w-3 hidden group-hover:inline"
                  />
                </div>
                <div className="flex h-8 items-center gap-2">
                  <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                    <Users className="h-4 w-4 flex-shrink-0" />
                    <span>{t("common.assignees")}</span>
                  </div>
                  <MemberDropdown
                    assigneesOnly
                    value={issue?.assignee_ids ?? undefined}
                    onChange={(val) => issueOperations.update(workspaceSlug, projectId, issueId, { assignee_ids: val })}
                    disabled={!isEditable}
                    projectId={projectId?.toString() ?? ""}
                    placeholder={t("issue.add.assignee")}
                    multiple
                    buttonVariant={
                      issue?.assignee_ids?.length > 1 ? "transparent-without-text" : "transparent-with-text"
                    }
                    className="group w-3/5 flex-grow"
                    buttonContainerClassName="w-full text-left"
                    buttonClassName={`text-sm justify-between ${
                      issue?.assignee_ids?.length > 0 ? "" : "text-custom-text-400"
                    }`}
                    hideIcon={issue.assignee_ids?.length === 0}
                    dropdownArrow
                    dropdownArrowClassName="h-3.5 w-3.5 hidden group-hover:inline"
                  />
                </div>
              </>
            )}

            <div className="flex h-8 items-center gap-2">
              <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                <CalendarClock className="h-4 w-4 flex-shrink-0" />
                <span>{t("common.order_by.start_date")}</span>
              </div>
              <DateDropdown
                placeholder={t("issue.add.start_date")}
                value={issue.start_date}
                onChange={(val) =>
                  handleDateTimeUpdate({
                    start_date: val ? renderFormattedPayloadDate(val) : null,
                  })
                }
                maxDate={maxDate ?? undefined}
                disabled={isDateTimeLocked}
                buttonVariant="transparent-with-text"
                className="group w-3/5 flex-grow"
                buttonContainerClassName="w-full text-left"
                buttonClassName={`text-sm ${issue?.start_date ? "" : "text-custom-text-400"}`}
                hideIcon
                clearIconClassName="h-3 w-3 hidden group-hover:inline"
                // TODO: add this logic
                // showPlaceholderIcon
              />
            </div>

            <div className="flex h-8 items-center gap-2">
              <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                <Clock className="h-4 w-4 flex-shrink-0" />
                <span>{t("starting_time")}</span>
              </div>
              <TimeDropdown
                value={issue.start_time}
                onChange={(val) =>
                  handleDateTimeUpdate({
                    start_time: val,
                  })
                }
                disabled={isDateTimeLocked}
                placeholder={t("add_start_time")}
                buttonVariant="transparent-with-text"
                className="w-3/4 flex-grow group"
                buttonContainerClassName="w-full text-left"
                buttonClassName={`text-sm ${issue?.start_time ? "" : "text-custom-text-400"}`}
                hideIcon
                clearIconClassName="h-3 w-3 hidden group-hover:inline"
              />
            </div>

            {isTask && (
              <TaskProperties
                compact
                issue={issue}
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                disabled={isEventDetailsReadOnly}
                onChange={handleEventDetailsUpdate}
              />
            )}
            {shouldShowSportField ? (
              <div className="flex h-8 items-center gap-2">
                <div className="flex w-2/5 flex-shrink-0 items-center gapa-1 text-sm text-custom-text-300">
                  <Volleyball className="h-4 w-4 flex-shrink-0" />
                  <span>{t("sport_field")}</span>
                </div>
                <SportDropdown
                  value={issue.sport}
                  onChange={(val: string | null) => {
                    handleEventDetailsUpdate({ sport: val });
                  }}
                  disabled={isSportLocked}
                  placeholder={t("add_sport")}
                  hideIcon
                  buttonVariant="transparent-with-text"
                  className="group w-3/5 flex-grow"
                  buttonContainerClassName="w-full text-left"
                  buttonClassName={`text-sm ${issue?.sport ? "" : "text-custom-text-400"}`}
                  clearIconClassName="h-3 w-3 hidden group-hover:inline"
                />
              </div>
            ) : null}

            {!isTask && (
              <>
                {/* opposition field */}
                <div className="flex h-8 items-center gap-2">
                  <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                    <Handshake className="h-4 w-4 flex-shrink-0" />
                    <span>Opposition</span>
                  </div>
                  <OppositionTeamProperty
                    storageKey={`opp-team-${issueId}`}
                    value={parseOppositionTeam(issue?.opposition_team)}
                    onChange={(team) =>
                      handleEventDetailsUpdate({
                        opposition_team: serializeOppositionTeam(team),
                      })
                    }
                    disabled={isEventDetailsReadOnly}
                  />
                </div>

                {/* program field */}
                <div className="flex h-8 items-center gap-2">
                  <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                    <User className="h-4 w-4 flex-shrink-0" />
                    <span>{t("program_field")}</span>
                  </div>
                  <ProgramDropdown
                    value={issue.program}
                    disabled
                    placeholder="Not set"
                    hideIcon
                    buttonVariant="transparent-with-text"
                    className="group w-3/5 flex-grow"
                    buttonContainerClassName="w-full text-left"
                    buttonClassName="text-sm"
                    clearIconClassName="h-3 w-3 hidden group-hover:inline"
                  />
                </div>

                {/* level field */}
                <div className="flex h-8 items-center gap-2">
                  <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                    <SignalIcon className="h-4 w-4 flex-shrink-0" />
                    <span>{t("level_field")}</span>
                  </div>
                  <LevelDropdown
                    value={issue.level}
                    disabled
                    placeholder="Not set"
                    hideIcon
                    buttonVariant="transparent-with-text"
                    className="group w-3/5 flex-grow"
                    buttonContainerClassName="w-full text-left"
                    buttonClassName="text-sm"
                    clearIconClassName="h-3 w-3 hidden group-hover:inline"
                  />
                </div>
              </>
            )}

            {projectId && areEstimateEnabledByProjectId(projectId) && (
              <div className="flex h-8 items-center gap-2">
                <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                  <Triangle className="h-4 w-4 flex-shrink-0" />
                  <span>{t("common.estimate")}</span>
                </div>
                <EstimateDropdown
                  value={issue?.estimate_point ?? undefined}
                  onChange={(val: string | undefined) =>
                    issueOperations.update(workspaceSlug, projectId, issueId, { estimate_point: val })
                  }
                  projectId={projectId}
                  disabled={!isEditable}
                  buttonVariant="transparent-with-text"
                  className="group w-3/5 flex-grow"
                  buttonContainerClassName="w-full text-left"
                  buttonClassName={`text-sm ${issue?.estimate_point !== null ? "" : "text-custom-text-400"}`}
                  placeholder={t("common.none")}
                  hideIcon
                  dropdownArrow
                  dropdownArrowClassName="h-3.5 w-3.5 hidden group-hover:inline"
                />
              </div>
            )}

            {projectDetails?.module_view && (
              <div className="flex min-h-8 gap-2">
                <div className="flex w-2/5 flex-shrink-0 gap-1 pt-2 text-sm text-custom-text-300">
                  <ModuleIcon className="h-4 w-4 flex-shrink-0" />
                  <span>{t("common.modules")}</span>
                </div>
                <IssueModuleSelect
                  className="w-3/5 flex-grow"
                  workspaceSlug={workspaceSlug}
                  projectId={projectId}
                  issueId={issueId}
                  issueOperations={issueOperations}
                  disabled={!isEditable}
                />
              </div>
            )}

            {projectDetails?.cycle_view && (
              <div className="flex h-8 items-center gap-2">
                <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                  <CycleIcon className="h-4 w-4 flex-shrink-0" />
                  <span>{t("common.cycle")}</span>
                </div>
                <IssueCycleSelect
                  className="w-3/5 flex-grow"
                  workspaceSlug={workspaceSlug}
                  projectId={projectId}
                  issueId={issueId}
                  issueOperations={issueOperations}
                  disabled={!isEditable}
                />
              </div>
            )}

            {/* <div className="flex h-8 items-center gap-2">
              <div className="flex w-2/5 flex-shrink-0 items-center gap-1 text-sm text-custom-text-300">
                <LayoutPanelTop className="h-4 w-4 flex-shrink-0" />
                <span>{t("common.parent")}</span>
              </div>
              <IssueParentSelectRoot
                className="h-full w-3/5 flex-grow"
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                issueId={issueId}
                issueOperations={issueOperations}
                disabled={!isEditable}
              />
            </div> */}

            {/* <div className="flex min-h-8 gap-2">
              <div className="flex w-2/5 flex-shrink-0 gap-1 pt-2 text-sm text-custom-text-300">
                <Tag className="h-4 w-4 flex-shrink-0" />
                <span>{t("common.labels")}</span>
              </div>
              <div className="h-full min-h-8 w-3/5 flex-grow">
                <IssueLabel
                  workspaceSlug={workspaceSlug}
                  projectId={projectId}
                  issueId={issueId}
                  disabled={!isEditable}
                />
              </div>
            </div> */}

            <IssueWorklogProperty
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              issueId={issueId}
              disabled={!isEditable}
            />

            <WorkItemAdditionalSidebarProperties
              workItemId={issue.id}
              workItemTypeId={issue.type_id}
              projectId={projectId}
              workspaceSlug={workspaceSlug}
              isEditable={isEditable}
            />
          </div>
        </div>
      </div>
    </>
  );
});

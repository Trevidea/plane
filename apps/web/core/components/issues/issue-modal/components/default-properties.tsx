"use client";

import React from "react";
import { observer } from "mobx-react";
import type { Control } from "react-hook-form";
import { Controller, useController, useWatch } from "react-hook-form";
import { Calendar, SignalHigh, User } from "lucide-react";
// plane imports
import { ETabIndices } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
// types
import type { ISearchIssueResponse, TIssue } from "@plane/types";
// ui
import { Avatar } from "@plane/ui";
import { getDate, getFileURL, getTabIndex, isDateTimePast, renderFormattedPayloadDate } from "@plane/utils";
// components
// import { CycleDropdown } from "@/components/dropdowns/cycle";
import { CategoryDropdown } from "@/components/dropdowns/category-property";
import { DateDropdown } from "@/components/dropdowns/date";
// import { EstimateDropdown } from "@/components/dropdowns/estimate";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
// import { ModuleDropdown } from "@/components/dropdowns/module/dropdown";
import { PriorityDropdown } from "@/components/dropdowns/priority";
// import { StateDropdown } from "@/components/dropdowns/state/dropdown";

import SportDropdown from "@/components/dropdowns/sport-property";
import { TimeDropdown } from "@/components/dropdowns/time-picker";
import { TaskAssignment } from "@/components/issues/issue-detail/task-assignment";
// import { ParentIssuesListModal } from "@/components/issues/parent-issues-list-modal";
// import { IssueLabelSelect } from "@/components/issues/select";
// helpers
// hooks
import { parseOppositionTeam, serializeOppositionTeam } from "@/helpers/opposition-team";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import { usePlatformOS } from "@/hooks/use-platform-os";
// plane web components
// import { IssueIdentifier } from "@/plane-web/components/issues/issue-details/issue-identifier";
import OppositionTeamProperty from "@/plane-web/components/issues/issue-details/opposition-team-property";

type TIssueDefaultPropertiesProps = {
  isTask?: boolean;
  control: Control<TIssue>;
  id: string | undefined;
  projectId: string | null;
  workspaceSlug: string;
  selectedParentIssue: ISearchIssueResponse | null;
  initialStartDate: string | null;
  initialStartTime: string | null;
  Level: string | null;
  Sport: string | null;
  Program: string | null;
  Year: string | null;
  Category: string | null;
  parentId: string | null;
  isDraft: boolean;
  handleFormChange: () => void;
  setSelectedParentIssue: (issue: ISearchIssueResponse) => void;
};

function TaskAssignmentField({
  control,
  workspaceSlug,
  projectId,
  handleFormChange,
  tabIndex,
}: Pick<TIssueDefaultPropertiesProps, "control" | "workspaceSlug" | "handleFormChange"> & {
  projectId: string;
  tabIndex: number;
}) {
  const { field: coaches } = useController({ control, name: "assignee_ids", defaultValue: [] });
  const { field: players } = useController({ control, name: "roster_player_ids", defaultValue: [] });
  return (
    <TaskAssignment
      workspaceSlug={workspaceSlug}
      projectId={projectId}
      tabIndex={tabIndex}
      issue={{ assignee_ids: coaches.value, roster_player_ids: players.value }}
      onChange={(data) => {
        if (data.assignee_ids !== undefined) coaches.onChange(data.assignee_ids);
        if (data.roster_player_ids !== undefined) players.onChange(data.roster_player_ids);
        handleFormChange();
      }}
    />
  );
}

function EventMetadataValue({ label, value, icon }: { label: string; value?: string | null; icon: React.ReactNode }) {
  const displayValue = value?.trim();

  return (
    <div className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded border border-custom-border-200 px-2 py-1 text-xs text-custom-text-200">
      {icon}
      <span className="break-words min-w-0">
        <span className={displayValue ? "sr-only" : undefined}>{label}: </span>
        {displayValue || "Not set"}
      </span>
    </div>
  );
}

export const IssueDefaultProperties: React.FC<TIssueDefaultPropertiesProps> = observer((props) => {
  const { control, id, projectId, workspaceSlug, initialStartDate, initialStartTime, isDraft, handleFormChange } =
    props;
  // store hooks
  const { t } = useTranslation();
  const { getProjectById } = useProject();
  const { data: currentUser } = useUser();
  const { isMobile } = usePlatformOS();
  // derived values
  const projectDetails = getProjectById(projectId);

  const { getIndex } = getTabIndex(ETabIndices.ISSUE_FORM, isMobile);

  const [startDate, dueDate] = useWatch({ control, name: ["start_date", "target_date"], disabled: !props.isTask });
  const minDate = new Date();
  minDate.setHours(0, 0, 0, 0);

  const isDateTimeLocked = !!id && !isDraft && isDateTimePast(initialStartDate, initialStartTime);
  const projectSport = projectDetails?.sport?.trim() || null;
  const currentSport = props.Sport?.trim() || null;
  const shouldShowSportField = !!projectSport || !!currentSport;
  const isSportLockedForCreation = !id && !!projectSport;
  const usesProgramMetadata = !id || isDraft;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* <Controller
        control={control}
        name="state_id"
        render={({ field: { value, onChange } }) => (
          <div className="h-7">
            <StateDropdown
              value={value}
              onChange={(stateId) => {
                onChange(stateId);
                handleFormChange();
              }}
              projectId={projectId ?? undefined}
              buttonVariant="border-with-text"
              tabIndex={getIndex("state_id")}
              isForWorkItemCreation={!id}
            />
          </div>
        )}
      /> */}

      {!props.isTask && (
        <>
          <EventMetadataValue
            label={t("year_field")}
            value={usesProgramMetadata ? projectDetails?.event_season : props.Year}
            icon={<Calendar aria-hidden="true" className="size-3 shrink-0" />}
          />

          <Controller
            control={control}
            name="category"
            render={({ field: { value, onChange } }) => (
              <div className="h-7">
                <CategoryDropdown
                  value={value}
                  onChange={(category) => {
                    onChange(category);
                    handleFormChange();
                  }}
                  buttonVariant="border-with-text"
                  placeholder={t("category_field")}
                />
              </div>
            )}
          />
        </>
      )}

      {props.isTask ? (
        projectId && (
          <TaskAssignmentField
            control={control}
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            handleFormChange={handleFormChange}
            tabIndex={getIndex("assignee_ids") ?? 0}
          />
        )
      ) : (
        <Controller
          control={control}
          name="assignee_ids"
          render={({ field: { value, onChange } }) => (
            <div className="h-7">
              <MemberDropdown
                assigneesOnly
                projectId={projectId ?? undefined}
                value={value}
                onChange={(assigneeIds) => {
                  onChange(assigneeIds);
                  handleFormChange();
                }}
                buttonVariant={value?.length > 0 ? "transparent-without-text" : "border-with-text"}
                buttonClassName={value?.length > 0 ? "hover:bg-transparent" : ""}
                placeholder={t("assignees")}
                multiple
                tabIndex={getIndex("assignee_ids")}
              />
            </div>
          )}
        />
      )}

      {shouldShowSportField ? (
        <Controller
          control={control}
          name="sport"
          render={({ field: { value, onChange } }) => (
            <div className="h-7">
              <SportDropdown
                value={value ?? null}
                onChange={(sport) => {
                  onChange(sport);
                  handleFormChange();
                }}
                placeholder={t("sport_field")}
                buttonVariant="border-with-text"
                tabIndex={getIndex("sport")}
                disabled={isSportLockedForCreation}
              />
            </div>
          )}
        />
      ) : null}

      {/* <Controller
        control={control}
        name="label_ids"
        render={({ field: { value, onChange } }) => (
          <div className="h-7">
            <IssueLabelSelect
              value={value}
              onChange={(labelIds) => {
                onChange(labelIds);
                handleFormChange();
              }}
              projectId={projectId ?? undefined}
              tabIndex={getIndex("label_ids")}
              createLabelEnabled={!!canCreateLabel}
            />
          </div>
        )}
      /> */}

      <Controller
        control={control}
        name="start_date"
        render={({ field: { value, onChange } }) => (
          <div className="h-7">
            <DateDropdown
              disabled={isDateTimeLocked}
              value={value}
              onChange={(date) => {
                onChange(date ? renderFormattedPayloadDate(date) : null);
                handleFormChange();
              }}
              buttonVariant="border-with-text"
              minDate={minDate}
              maxDate={props.isTask && dueDate ? (getDate(dueDate) ?? undefined) : undefined}
              placeholder={t("start_date")}
              tabIndex={getIndex("start_date")}
            />
          </div>
        )}
      />
      <Controller
        control={control}
        name="start_time"
        render={({ field: { value, onChange } }) => (
          <div className="h-7">
            <TimeDropdown
              disabled={isDateTimeLocked}
              value={value ?? null}
              onChange={(time) => {
                onChange(time);
                handleFormChange();
              }}
              placeholder={t("starting_time")}
              buttonVariant="border-with-text"
              tabIndex={getIndex("start_time")}
            />
          </div>
        )}
      />

      {props.isTask && (
        <>
          <Controller
            control={control}
            name="target_date"
            render={({ field: { value, onChange } }) => (
              <div className="h-7">
                <DateDropdown
                  value={value}
                  onChange={(date) => {
                    onChange(date ? renderFormattedPayloadDate(date) : null);
                    handleFormChange();
                  }}
                  buttonVariant="border-with-text"
                  minDate={startDate ? (getDate(startDate) ?? minDate) : minDate}
                  placeholder={t("due_date")}
                  tabIndex={getIndex("target_date")}
                />
              </div>
            )}
          />
          <Controller
            control={control}
            name="priority"
            render={({ field: { value, onChange } }) => (
              <div className="h-7">
                <PriorityDropdown
                  value={value === "none" ? null : value}
                  onChange={(priority) => {
                    onChange(priority);
                    handleFormChange();
                  }}
                  buttonVariant="border-with-text"
                  tabIndex={getIndex("priority")}
                />
              </div>
            )}
          />
          {(!id || isDraft) && currentUser && (
            <div
              className="inline-flex h-7 min-w-0 max-w-56 items-center gap-1.5 whitespace-nowrap rounded border border-custom-border-200 px-2 text-xs text-custom-text-200"
              title={currentUser.display_name}
            >
              <span className="shrink-0">{t("common.created_by")}</span>
              <Avatar name={currentUser.display_name} src={getFileURL(currentUser.avatar_url ?? "")} size="sm" />
              <span className="min-w-0 truncate">{currentUser.display_name}</span>
            </div>
          )}
        </>
      )}

      {!props.isTask && (
        <>
          <EventMetadataValue
            label="Men/Women"
            value={usesProgramMetadata ? projectDetails?.event_program : props.Program}
            icon={<User aria-hidden="true" className="size-3 shrink-0" />}
          />

          <EventMetadataValue
            label={t("level_field")}
            value={usesProgramMetadata ? projectDetails?.event_level : props.Level}
            icon={<SignalHigh aria-hidden="true" className="size-3 shrink-0" />}
          />
        </>
      )}

      {/* {projectDetails?.cycle_view && (
        <Controller
          control={control}
          name="cycle_id"
          render={({ field: { value, onChange } }) => (
            <div className="h-7">
              <CycleDropdown
                projectId={projectId ?? undefined}
                onChange={(cycleId) => {
                  onChange(cycleId);
                  handleFormChange();
                }}
                placeholder={t("cycle.label", { count: 1 })}
                value={value}
                buttonVariant="border-with-text"
                tabIndex={getIndex("cycle_id")}
              />
            </div>
          )}
        />
      )} */}

      {/* {projectDetails?.module_view && workspaceSlug && (
        <Controller
          control={control}
          name="module_ids"
          render={({ field: { value, onChange } }) => (
            <div className="h-7">
              <ModuleDropdown
                projectId={projectId ?? undefined}
                value={value ?? []}
                onChange={(moduleIds) => {
                  onChange(moduleIds);
                  handleFormChange();
                }}
                placeholder={t("modules")}
                buttonVariant="border-with-text"
                tabIndex={getIndex("module_ids")}
                multiple
                showCount
              />
            </div>
          )}
        />
      )} */}

      {/* {projectId && areEstimateEnabledByProjectId(projectId) && (
        <Controller
          control={control}
          name="estimate_point"
          render={({ field: { value, onChange } }) => (
            <div className="h-7">
              <EstimateDropdown
                value={value || undefined}
                onChange={(estimatePoint) => {
                  onChange(estimatePoint);
                  handleFormChange();
                }}
                projectId={projectId}
                buttonVariant="border-with-text"
                tabIndex={getIndex("estimate_point")}
                placeholder={t("estimate")}
              />
            </div>
          )}
        />
      )} */}

      {/* <div className="h-7">
        {parentId ? (
          <CustomMenu
            customButton={
              <button
                type="button"
                className="flex cursor-pointer items-center justify-between gap-1 h-full rounded border-[0.5px] border-custom-border-300 px-2 py-0.5 text-xs hover:bg-custom-background-80"
              >
                {selectedParentIssue?.project_id && (
                  <IssueIdentifier
                    projectId={selectedParentIssue.project_id}
                    issueTypeId={selectedParentIssue.type_id}
                    projectIdentifier={selectedParentIssue?.project__identifier}
                    issueSequenceId={selectedParentIssue.sequence_id}
                    textContainerClassName="text-xs"
                  />
                )}
              </button>
            }
            placement="bottom-start"
            className="h-full w-full"
            customButtonClassName="h-full"
            tabIndex={getIndex("parent_id")}
          >
            <>
              <CustomMenu.MenuItem className="!p-1" onClick={() => setParentIssueListModalOpen(true)}>
                {t("change_parent_issue")}
              </CustomMenu.MenuItem>
              <Controller
                control={control}
                name="parent_id"
                render={({ field: { onChange } }) => (
                  <CustomMenu.MenuItem
                    className="!p-1"
                    onClick={() => {
                      onChange(null);
                      handleFormChange();
                    }}
                  >
                    {t("remove_parent_issue")}
                  </CustomMenu.MenuItem>
                )}
              />
            </>
          </CustomMenu>
        ) : (
          <button
            type="button"
            className="flex cursor-pointer items-center justify-between gap-1 h-full rounded border-[0.5px] border-custom-border-300 px-2 py-0.5 text-xs hover:bg-custom-background-80"
            onClick={() => setParentIssueListModalOpen(true)}
          >
            <LayoutPanelTop className="h-3 w-3 flex-shrink-0" />
            <span className="whitespace-nowrap">{t("add_parent")}</span>
          </button>
        )}
      </div>
      <Controller
        control={control}
        name="parent_id"
        render={({ field: { onChange } }) => (
          <ParentIssuesListModal
            isOpen={parentIssueListModalOpen}
            handleClose={() => setParentIssueListModalOpen(false)}
            onChange={(issue) => {
              onChange(issue.id);
              handleFormChange();
              setSelectedParentIssue(issue);
            }}
            projectId={projectId ?? undefined}
            issueId={isDraft ? undefined : id}
          />
        )}
      /> */}

      {!props.isTask && (
        <Controller
          control={control}
          name="opposition_team"
          defaultValue={null}
          render={({ field: { value, onChange } }) => (
            <div
              className="h-7 w-fit border rounded-md flex items-center"
              style={{ borderColor: "rgba(var(--color-border-300))" }}
            >
              <OppositionTeamProperty
                storageKey={`opp-team-${id}`}
                value={parseOppositionTeam(value)}
                onChange={(team) => {
                  onChange(serializeOppositionTeam(team));
                  handleFormChange();
                }}
              />
            </div>
          )}
        />
      )}
    </div>
  );
});

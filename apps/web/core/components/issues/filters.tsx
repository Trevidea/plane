"use client";

import { useCallback, useState } from "react";
import { observer } from "mobx-react";
import { ChartNoAxesColumn, ChevronDown, SlidersHorizontal } from "lucide-react";
// plane imports
import { EIssueFilterType, ISSUE_STORE_TO_FILTERS_MAP } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import type { IIssueDisplayFilterOptions, IIssueDisplayProperties } from "@plane/types";
import { EIssueLayoutTypes, EIssuesStoreType } from "@plane/types";
import { CustomMenu } from "@plane/ui";
// hooks
import { useIssues } from "@/hooks/store/use-issues";
// plane web imports
import type { TProject } from "@/plane-web/types";
// local imports
import { WorkItemsModal } from "../analytics/work-items/modal";
import { WorkItemFiltersToggle } from "../work-item-filters/filters-toggle";
import {
  DisplayFiltersSelection,
  FiltersDropdown,
  LayoutSelection,
  MobileLayoutSelection,
} from "./issue-layouts/filters";
import { SWIMLANE_VIEWS } from "./issue-layouts/kanban/coaching-swimlane-model";
import { useSwimlanePreference } from "./issue-layouts/kanban/use-swimlane-preference";

type Props = {
  currentProjectDetails: TProject | undefined;
  projectId: string;
  workspaceSlug: string;
  canUserCreateIssue: boolean | undefined;
  storeType?: EIssuesStoreType.PROJECT | EIssuesStoreType.EPIC;
};
const LAYOUTS = [
  EIssueLayoutTypes.LIST,
  EIssueLayoutTypes.KANBAN,
  EIssueLayoutTypes.CALENDAR,
  EIssueLayoutTypes.SPREADSHEET,
  EIssueLayoutTypes.GANTT,
];
const WORK_ITEM_LAYOUTS = [EIssueLayoutTypes.LIST, EIssueLayoutTypes.KANBAN, EIssueLayoutTypes.SPREADSHEET];

export const HeaderFilters = observer((props: Props) => {
  const {
    currentProjectDetails,
    projectId,
    workspaceSlug,
    canUserCreateIssue,
    storeType = EIssuesStoreType.PROJECT,
  } = props;
  // i18n
  const { t } = useTranslation();
  // states
  const [analyticsModal, setAnalyticsModal] = useState(false);
  // store hooks
  const {
    issuesFilter: { issueFilters, updateFilters },
  } = useIssues(storeType);
  // derived values
  const activeLayout = issueFilters?.displayFilters?.layout;
  const layouts = storeType === EIssuesStoreType.PROJECT ? WORK_ITEM_LAYOUTS : LAYOUTS;
  const layoutDisplayFiltersOptions = ISSUE_STORE_TO_FILTERS_MAP[storeType]?.layoutOptions[activeLayout];
  const { view: swimlaneView, selectView } = useSwimlanePreference(
    workspaceSlug,
    projectId,
    currentProjectDetails?.default_swimlane_view ?? "stage"
  );

  const handleLayoutChange = useCallback(
    (layout: EIssueLayoutTypes) => {
      if (!workspaceSlug || !projectId) return;
      updateFilters(workspaceSlug, projectId, EIssueFilterType.DISPLAY_FILTERS, { layout: layout });
    },
    [workspaceSlug, projectId, updateFilters]
  );

  const handleDisplayFilters = useCallback(
    (updatedDisplayFilter: Partial<IIssueDisplayFilterOptions>) => {
      if (!workspaceSlug || !projectId) return;
      updateFilters(workspaceSlug, projectId, EIssueFilterType.DISPLAY_FILTERS, updatedDisplayFilter);
    },
    [workspaceSlug, projectId, updateFilters]
  );

  const handleDisplayProperties = useCallback(
    (property: Partial<IIssueDisplayProperties>) => {
      if (!workspaceSlug || !projectId) return;
      updateFilters(workspaceSlug, projectId, EIssueFilterType.DISPLAY_PROPERTIES, property);
    },
    [workspaceSlug, projectId, updateFilters]
  );

  return (
    <>
      <WorkItemsModal
        isOpen={analyticsModal}
        onClose={() => setAnalyticsModal(false)}
        projectDetails={currentProjectDetails ?? undefined}
        isEpic={storeType === EIssuesStoreType.EPIC}
      />
      <div className="hidden @4xl:flex">
        <LayoutSelection
          layouts={layouts}
          onChange={(layout) => handleLayoutChange(layout)}
          selectedLayout={activeLayout}
        />
      </div>
      <div className="flex @4xl:hidden">
        <MobileLayoutSelection
          layouts={layouts}
          onChange={(layout) => handleLayoutChange(layout)}
          activeLayout={activeLayout}
        />
      </div>
      <WorkItemFiltersToggle entityType={storeType} entityId={projectId} />
      {storeType === EIssuesStoreType.PROJECT &&
        currentProjectDetails?.sport &&
        activeLayout === EIssueLayoutTypes.KANBAN && (
          <CustomMenu
            placement="bottom-end"
            className="w-max shrink-0"
            customButtonClassName="whitespace-nowrap"
            customButton={
              <span className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded border border-custom-border-200 bg-custom-background-100 px-2 text-xs text-custom-text-200">
                <span className="hidden @4xl:inline">Swimlanes:</span>
                {SWIMLANE_VIEWS.find((option) => option.value === swimlaneView)?.label}
                <ChevronDown className="size-3.5 shrink-0" />
              </span>
            }
          >
            {SWIMLANE_VIEWS.map((option) => (
              <CustomMenu.MenuItem key={option.value} onClick={() => selectView(option.value)}>
                {option.label}
              </CustomMenu.MenuItem>
            ))}
          </CustomMenu>
        )}
      {!(storeType === EIssuesStoreType.PROJECT && activeLayout === EIssueLayoutTypes.SPREADSHEET) && (
        <FiltersDropdown
          miniIcon={<SlidersHorizontal className="size-3.5" />}
          title={t("common.display")}
          placement="bottom-end"
        >
          <DisplayFiltersSelection
            layoutDisplayFiltersOptions={layoutDisplayFiltersOptions}
            displayFilters={issueFilters?.displayFilters ?? {}}
            handleDisplayFiltersUpdate={handleDisplayFilters}
            displayProperties={issueFilters?.displayProperties ?? {}}
            handleDisplayPropertiesUpdate={handleDisplayProperties}
            cycleViewDisabled={!currentProjectDetails?.cycle_view}
            moduleViewDisabled={!currentProjectDetails?.module_view}
            isEpic={storeType === EIssuesStoreType.EPIC}
          />
        </FiltersDropdown>
      )}
      {canUserCreateIssue ? (
        <Button
          className="hidden md:block px-2"
          onClick={() => setAnalyticsModal(true)}
          variant="neutral-primary"
          size="sm"
        >
          <div className="hidden @4xl:flex">{t("common.analytics")}</div>
          <div className="flex @4xl:hidden">
            <ChartNoAxesColumn className="size-3.5" />
          </div>
        </Button>
      ) : (
        <></>
      )}
    </>
  );
});

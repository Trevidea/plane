"use client";

import type { ReactNode } from "react";
import { createContext, useContext, useMemo, useState } from "react";
import { observer } from "mobx-react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { RefreshCw } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { Button, cn } from "@plane/ui";
import { useUserPermissions } from "@/hooks/store/user";
import { useUserReadOnly } from "@/hooks/use-user-readonly";
import type { TRosterTab } from "../store/roster-context";
import { useRoster } from "../store/roster-context";
import { playerPosition } from "../utils/roster-group-positions";
import { isRosterGroupPlayer, summarizeRoster } from "../utils/roster-presentation";
import { useRosterGroups } from "../utils/use-roster-groups";
import { DelegatedRosterEditor } from "./delegated-roster-editor";
import { RosterIssueReport } from "./roster-issue-report";

type RosterView = TRosterTab | "groups";

const RosterGroupToolbarContext = createContext<{
  navigationContainer: HTMLDivElement | null;
  headerActionsContainer: HTMLDivElement | null;
}>({ navigationContainer: null, headerActionsContainer: null });

export const RosterGroupToolbar = ({ navigation, children }: { navigation?: ReactNode; children: ReactNode }) => {
  const { navigationContainer, headerActionsContainer } = useContext(RosterGroupToolbarContext);
  return (
    <>
      {navigation &&
        navigationContainer &&
        createPortal(
          <div role="group" aria-label="Group navigation" className="flex flex-wrap items-center gap-2">
            {navigation}
          </div>,
          navigationContainer
        )}
      {headerActionsContainer &&
        createPortal(
          <div role="group" aria-label="Group actions" className="flex min-w-0 flex-wrap items-center gap-2">
            {children}
          </div>,
          headerActionsContainer
        )}
    </>
  );
};

type RosterViewsProps = {
  children: ReactNode;
  showGroups: boolean;
  headerActionsContainer?: HTMLDivElement | null;
};

export const RosterViews = observer(({ children, showGroups, headerActionsContainer = null }: RosterViewsProps) => {
  const {
    allPlayers,
    isLoading,
    isLoadingEvents,
    refetchRoster,
    refetchEvents,
    rosterTab,
    setRosterTab,
    canManage,
    workspaceSlug,
    projectId,
    clearSelectedPlayers,
  } = useRoster();
  const router = useRouter();
  const { allowPermissions } = useUserPermissions();
  const isReadOnly = useUserReadOnly();
  const [navigationContainer, setNavigationContainer] = useState<HTMLDivElement | null>(null);
  const canViewGroups = canManage && !isReadOnly;
  const { data: rosterGroups } = useRosterGroups(workspaceSlug, projectId, canViewGroups);
  const positionGroupCount = useMemo(
    () => new Set(allPlayers.filter(isRosterGroupPlayer).map(playerPosition).filter(Boolean)).size,
    [allPlayers]
  );
  const groupCount =
    rosterGroups && (!isLoading || allPlayers.length > 0) ? rosterGroups.groups.length + positionGroupCount : undefined;
  const rosterHref = `/${workspaceSlug}/projects/${projectId}/roster`;
  const activeTab = showGroups ? (canViewGroups ? "groups" : undefined) : rosterTab;
  const summary = summarizeRoster(allPlayers);
  const tabs: { key: RosterView; label: string; count?: number }[] = [
    { key: "all", label: "All players", count: summary.active },
    { key: "inactive", label: "Inactive", count: summary.inactive },
  ];
  if (canViewGroups) tabs.push({ key: "groups", label: groupCount === undefined ? "Group" : `Group(${groupCount})` });
  if (canManage) {
    tabs.push(
      { key: "requests", label: "Join requests", count: summary.requests },
      { key: "events", label: "Event log" }
    );
  }

  const showEventLog = rosterTab === "events" && canManage;
  const isRefreshing = showEventLog ? isLoadingEvents : isLoading;
  const refresh = showEventLog ? refetchEvents : refetchRoster;

  const selectTab = (tab: RosterView) => {
    if (tab === "groups") {
      if (!showGroups) {
        clearSelectedPlayers();
        router.push(`${rosterHref}/groups`, { scroll: false });
      }
      return;
    }
    setRosterTab(tab);
    if (showGroups) router.push(rosterHref, { scroll: false });
  };

  return (
    <div className="roster-surface @container/roster relative flex h-full min-h-0 w-full flex-col bg-custom-background-100">
      <div
        className={cn(
          "flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-custom-border-200 px-4 py-2 sm:px-6",
          !showGroups && "@4xl/roster:justify-between"
        )}
      >
        {!showGroups && canManage && <RosterIssueReport key={projectId} />}
        {!showGroups &&
          !canManage &&
          allowPermissions(
            [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
            EUserPermissionsLevel.WORKSPACE,
            workspaceSlug
          ) && (
            <DelegatedRosterEditor key={projectId} slug={workspaceSlug} project={projectId} onChange={refetchRoster} />
          )}
        {showGroups && canViewGroups && (
          <div ref={setNavigationContainer} className="order-first min-w-0 empty:hidden @4xl/roster:order-none" />
        )}
        <div
          className="order-first flex min-w-0 basis-full flex-wrap items-center gap-1 @4xl/roster:order-none @4xl/roster:basis-auto"
          role="tablist"
          aria-label="Roster views"
        >
          {tabs.map((tab, index) => (
            <Button
              key={tab.key}
              unstyled
              id={`roster-tab-${tab.key}`}
              role="tab"
              aria-label={`${tab.label}${tab.count !== undefined ? ` (${tab.count})` : ""}`}
              aria-controls="roster-view-panel"
              aria-selected={activeTab === tab.key}
              tabIndex={(activeTab ?? "all") === tab.key ? 0 : -1}
              onClick={() => selectTab(tab.key)}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : event.key === "ArrowLeft"
                      ? (index - 1 + tabs.length) % tabs.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : -1;
                if (next < 0) return;
                event.preventDefault();
                selectTab(tabs[next].key);
                document.getElementById(`roster-tab-${tabs[next].key}`)?.focus();
              }}
              className={cn(
                "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium text-custom-text-300 hover:bg-custom-background-90 hover:text-custom-text-100 @4xl/roster:gap-2 @4xl/roster:px-3",
                activeTab === tab.key && "bg-custom-background-80 text-custom-text-100"
              )}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[11px] tabular-nums",
                    tab.key === "requests" && tab.count > 0
                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "bg-custom-background-90 text-custom-text-300"
                  )}
                >
                  ({tab.count})
                </span>
              )}
            </Button>
          ))}
        </div>
        {!showGroups && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 @4xl/roster:ml-auto @4xl/roster:justify-end @4xl/roster:gap-x-4">
            <Button
              variant="neutral-primary"
              size="sm"
              prependIcon={<RefreshCw aria-hidden="true" className={cn(isRefreshing && "motion-safe:animate-spin")} />}
              loading={isRefreshing}
              aria-busy={isRefreshing}
              onClick={() => void refresh()}
            >
              Refresh
            </Button>
            {canManage && (
              <div
                className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-custom-text-300 @4xl/roster:gap-x-4"
                aria-label="Account summary"
              >
                <span className="whitespace-nowrap">
                  <i className="mr-1.5 inline-block size-1.5 rounded-full bg-emerald-500" />
                  {summary.linked} linked
                </span>
                <span className="whitespace-nowrap">
                  <i className="mr-1.5 inline-block size-1.5 rounded-full bg-amber-500" />
                  {summary.requests} requested
                </span>
                <span className="whitespace-nowrap">
                  <i className="mr-1.5 inline-block size-1.5 rounded-full bg-custom-text-400" />
                  {summary.unmatched} not linked
                </span>
              </div>
            )}
          </div>
        )}
      </div>
      <div
        id="roster-view-panel"
        role={activeTab ? "tabpanel" : undefined}
        aria-labelledby={activeTab && `roster-tab-${activeTab}`}
        className="flex min-h-0 flex-1 flex-col"
      >
        <RosterGroupToolbarContext.Provider value={{ navigationContainer, headerActionsContainer }}>
          {children}
        </RosterGroupToolbarContext.Provider>
      </div>
    </div>
  );
});

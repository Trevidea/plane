"use client";

import { useEffect, useRef } from "react";
import { observer } from "mobx-react";
import { useParams, useSearchParams } from "next/navigation";
import { ContentWrapper } from "@/components/core/content-wrapper";
import { PageHead } from "@/components/core/page-title";
import { beginWorkflow } from "@/helpers/workflow-diagnostics";
import type { WorkflowOperation } from "@/helpers/workflow-diagnostics";
import { useUser } from "@/hooks/store/user";
import { useTeamOverviewAccess } from "@/plane-web/components/projects/navigation/team-overview";
import { useTeamOverview } from "../hooks/use-team-overview";
import type { Period } from "../model";
import { activityTypes, periods } from "../model";
import { OverviewHeader } from "./overview-header";
import { Empty, linkStyle } from "./overview-ui";
import { TeamOverviewDashboard } from "./team-overview-dashboard";

export const TeamOverviewPage = observer(() => {
  const { workspaceSlug, projectId } = useParams<{ workspaceSlug: string; projectId: string }>();
  const userId = useUser().data?.id;
  const allowed = useTeamOverviewAccess(workspaceSlug, projectId);
  const base = `/${encodeURIComponent(workspaceSlug)}/projects/${projectId}`;
  const query = useSearchParams();
  const selectedPeriod = query.get("period");
  const period =
    selectedPeriod && Object.prototype.hasOwnProperty.call(periods, selectedPeriod)
      ? (selectedPeriod as Period)
      : "week";
  const position = query.get("position");
  const activityFilter = activityTypes.find((type) => type === query.get("activity")) ?? "All";
  const filterOperation = useRef<{
    scope: string;
    key: string;
    value: string | null;
    operation: WorkflowOperation;
  } | null>(null);
  const changeFilter = (key: "period" | "position" | "activity", value: string | null) => {
    const url = new URL(window.location.href);
    if (url.searchParams.get(key) === value) return;
    filterOperation.current?.operation.abandon();
    const operation = beginWorkflow(workspaceSlug, projectId, "coaching-card", "team-overview-filter");
    filterOperation.current = operation ? { scope: base, key, value, operation } : null;
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
    window.history.replaceState(null, "", url);
  };
  const { data, overview, error, isValidating, refresh } = useTeamOverview({
    workspaceSlug,
    projectId,
    userId,
    allowed,
    period,
    position,
  });
  const forbidden = !allowed || error?.response?.status === 403;
  useEffect(() => {
    const pending = filterOperation.current;
    if (!pending || pending.scope !== base || query.get(pending.key) !== pending.value) return;
    if (forbidden) pending.operation.abandon();
    else if (error) pending.operation.unverified();
    else if (overview) pending.operation.complete();
    else return;
    filterOperation.current = null;
  }, [base, error, forbidden, overview, query]);
  useEffect(
    () => () => {
      filterOperation.current?.operation.abandon();
      filterOperation.current = null;
    },
    [base]
  );

  return (
    <>
      <PageHead title="Team Overview" />
      <OverviewHeader
        key={base}
        {...{ workspaceSlug, projectId, period, position }}
        change={changeFilter}
        overview={error || forbidden ? undefined : overview}
        data={error || forbidden ? undefined : data}
      />
      <ContentWrapper className="roster-surface @container bg-custom-background-90 text-custom-text-100 [[data-theme^=dark]_&]:bg-custom-background-100">
        {forbidden ? (
          <Empty>Team Overview is available to program and workspace staff.</Empty>
        ) : error ? (
          <div role="alert" className="p-8 text-center text-sm">
            Could not load Team Overview.{" "}
            <button className={linkStyle} disabled={isValidating} onClick={() => void refresh()}>
              {isValidating ? "Retrying…" : "Try again"}
            </button>
          </div>
        ) : overview && data && userId ? (
          <TeamOverviewDashboard
            key={base + userId}
            {...{ overview, data, userId, workspaceSlug, projectId, base, period, position, refresh }}
            filter={activityFilter}
            setFilter={(type) => changeFilter("activity", type === "All" ? null : type)}
          />
        ) : (
          <p role="status" className="p-8 text-center text-sm text-custom-text-300">
            Loading Team Overview…
          </p>
        )}
      </ContentWrapper>
    </>
  );
});

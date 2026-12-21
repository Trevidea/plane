"use client";

import { useMemo, useState } from "react";
import type { AxiosError } from "axios";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { Activity, BarChart3, Check, ChevronRight, Film, Layers, User, Users } from "lucide-react";
import { API_BASE_URL } from "@plane/constants";
import { cn } from "@plane/utils";
import { ContentWrapper } from "@/components/core/content-wrapper";
import { PageHead } from "@/components/core/page-title";
import { useUser } from "@/hooks/store/user";
import { useTeamOverviewAccess } from "@/plane-web/components/projects/navigation/team-overview";
import { APIService } from "@/services/api.service";
import { groupPositions, positionName } from "../roster/utils/roster-group-positions";
import { BehindRow, RequestRow, useOverviewActions } from "./actions";
import { Details } from "./details";
import type { Detail } from "./details";
import { TeamEvents } from "./events";
import { OverviewHeader } from "./header";
import { activityTypes, buildOverview, percentage, periods, plural, rate } from "./model";
import type { ActivityType, Overview, OverviewData, Period, Player } from "./model";
import {
  ActivityFeed,
  age,
  Bar,
  Empty,
  hoverRow,
  Initials,
  linkStyle,
  meta,
  Metric,
  Panel,
  row,
  success,
  warning,
} from "./ui";

class OverviewService extends APIService {
  async load(workspaceSlug: string, projectId: string): Promise<OverviewData> {
    const response = await this.get(
      `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${encodeURIComponent(projectId)}/team-overview/`
    );
    return response.data;
  }
}
const service = new OverviewService(API_BASE_URL);

type ChangeFilter = (key: "period" | "position" | "activity", value: string | null) => void;

export const TeamOverviewPage = observer(() => {
  const { workspaceSlug, projectId } = useParams<{ workspaceSlug: string; projectId: string }>();
  const userId = useUser().data?.id;
  const allowed = useTeamOverviewAccess(workspaceSlug, projectId);
  const base = `/${encodeURIComponent(workspaceSlug)}/projects/${projectId}`;
  const query = useSearchParams();
  const selected = query.get("period");
  const period = selected && Object.prototype.hasOwnProperty.call(periods, selected) ? (selected as Period) : "week";
  const position = query.get("position");
  const filter = activityTypes.find((t) => t === query.get("activity")) ?? "All";
  const change: ChangeFilter = (key, value) => {
    const url = new URL(window.location.href);
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
    window.history.replaceState(null, "", url);
  };
  const { data, error, isValidating, mutate } = useSWR<OverviewData, AxiosError>(
    allowed && userId ? ["team-overview", base, userId] : null,
    () => service.load(workspaceSlug, projectId),
    {
      refreshInterval: 60000,
      errorRetryCount: 3,
      shouldRetryOnError: (error) => {
        const status = error.response?.status;
        return status === undefined || status >= 500;
      },
      keepPreviousData: false,
    }
  );
  const overview = useMemo(() => data && buildOverview(data, period, position), [data, period, position]);
  const forbidden = !allowed || error?.response?.status === 403;
  return (
    <>
      <PageHead title="Team Overview" />
      <OverviewHeader
        key={base}
        {...{ workspaceSlug, projectId, period, position, change }}
        overview={error || forbidden ? undefined : overview}
        data={error || forbidden ? undefined : data}
      />
      <ContentWrapper className="roster-surface @container bg-custom-background-90 text-custom-text-100 [[data-theme^=dark]_&]:bg-custom-background-100">
        {forbidden ? (
          <Empty>Team Overview is available to program and workspace staff.</Empty>
        ) : error ? (
          <div role="alert" className="p-8 text-center text-sm">
            Could not load Team Overview.{" "}
            <button className={linkStyle} disabled={isValidating} onClick={() => void mutate()}>
              {isValidating ? "Retrying…" : "Try again"}
            </button>
          </div>
        ) : overview && data && userId ? (
          <Dashboard
            key={base + userId}
            {...{ overview, data, userId, workspaceSlug, projectId, base, period, position, filter }}
            setFilter={(type) => change("activity", type === "All" ? null : type)}
            refresh={mutate}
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

type Props = {
  overview: Overview;
  data: OverviewData;
  userId: string;
  workspaceSlug: string;
  projectId: string;
  base: string;
  period: Period;
  position: string | null;
  filter: ActivityType;
  setFilter: (type: ActivityType) => void;
  refresh: () => Promise<unknown>;
};

function Dashboard({
  overview: o,
  data,
  userId,
  workspaceSlug,
  projectId,
  base,
  period,
  position,
  filter,
  setFilter,
  refresh,
}: Props) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const actions = useOverviewActions(workspaceSlug, projectId, userId, refresh);
  const detailPosition = detail && "position" in detail ? detail.position : undefined;
  const detailOverview =
    detailPosition === undefined || detailPosition === position ? o : buildOverview(data, period, detailPosition);
  const openPlayer = (player: Player) => {
    const group = detail?.kind === "position" ? detail.id : undefined;
    setDetail(
      player.requested_at ? { kind: "requests", position: group } : { kind: "player", id: player.id, position: group }
    );
  };
  const openPosition = (key: string) => setDetail({ kind: "position", id: key });
  const max = Math.max(1, ...o.stages.map((stage) => stage.cards.length));
  const filmHint =
    period === "season" && !data.season_start
      ? "All program assignments"
      : o.priorFilm.total
        ? `${percentage(o.priorFilm)} ${period === "today" ? "yesterday" : period === "week" ? "last week" : "in the prior 30 days"}`
        : o.film.total
          ? `${o.film.reviewed} of ${o.film.total} assignments reviewed`
          : "No film assigned in this period";
  return (
    <div className="flex w-full flex-col gap-4 p-4 @lg:p-6 @7xl:min-h-full">
      <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4 @4xl:gap-4">
        <Metric
          icon={Users}
          iconColor="bg-custom-primary-100/10 text-custom-primary-100"
          title="Players on roster"
          value={o.players.length}
          unit={position === null ? "" : positionName(position)}
          hint={`${plural(o.linked, "linked account")} · ${o.players.length - o.linked} not linked`}
          onClick={() => setDetail({ kind: "roster" })}
        />
        <Metric
          icon={User}
          iconColor={
            o.requests.length
              ? "bg-amber-500/10 text-amber-700 [[data-theme^=dark]_&]:text-amber-300"
              : "bg-emerald-500/10 text-emerald-700 [[data-theme^=dark]_&]:text-emerald-300"
          }
          title="Waiting for approval"
          value={o.requests.length}
          unit={o.requests.length === 1 ? "request" : "requests"}
          hint={o.requests.length ? `Oldest ${age(o.requests[0].requested_at!)}` : "All caught up"}
          color={o.requests.length ? warning : undefined}
          onClick={() => setDetail({ kind: "requests" })}
        />
        <Metric
          icon={Layers}
          iconColor="bg-violet-500/10 text-violet-700 [[data-theme^=dark]_&]:text-violet-300"
          title="Cards assigned"
          value={o.assigned.length}
          unit={periods[period].toLowerCase()}
          hint={`${o.activeCount} active right now`}
          onClick={() => setDetail({ kind: "assigned" })}
        />
        <Metric
          icon={Film}
          iconColor="bg-emerald-500/10 text-emerald-700 [[data-theme^=dark]_&]:text-emerald-300"
          title="Film reviewed"
          value={percentage(o.film)}
          unit="of assigned film cards"
          hint={filmHint}
          progress={rate(o.film)}
          onClick={() => setDetail({ kind: "film" })}
        />
      </div>
      <div className="grid gap-4 @4xl:grid-cols-2 @7xl:grow @7xl:grid-cols-[minmax(0,1.2fr)_repeat(2,minmax(0,1fr))]">
        <TeamEvents base={base} upcoming={data.upcoming_events} past={data.past_events} />
        <Panel
          icon={BarChart3}
          title="Cards by stage"
          hint={`${plural(o.activeCount, "active card")}`}
          action={
            <Link className={linkStyle} href={base + "/issues"}>
              Open Cards
            </Link>
          }
        >
          {o.stages.length ? (
            o.stages.map((stage) => (
              <Bar
                key={stage.id}
                label={stage.name}
                color={stage.color}
                value={stage.cards.length}
                width={(100 * stage.cards.length) / max}
                onClick={() => setDetail({ kind: "stage", id: stage.id })}
              />
            ))
          ) : (
            <Empty>No card stages configured yet.</Empty>
          )}
          <h3 className="mb-1 mt-3.5 border-t border-custom-border-200 pt-2.5 text-[12.5px] text-custom-text-300">
            Active cards by coach
          </h3>
          <div className="max-h-48 overflow-y-auto">
            {o.coaches.length ? (
              o.coaches.map(([id, coach]) => (
                <button
                  key={id}
                  className={cn(hoverRow, "min-h-[38px]")}
                  onClick={() => setDetail({ kind: "coach", id })}
                >
                  <Initials name={coach.name} />
                  <span className="flex min-w-0 flex-1 flex-col @sm:flex-row @sm:items-center @sm:justify-between @sm:gap-2">
                    <span className="truncate font-medium">{coach.name}</span>
                    <span className={cn(meta, "@sm:shrink-0")}>
                      {plural(coach.cards.length, "card")} · {coach.waiting} waiting on players
                    </span>
                  </span>
                  <ChevronRight size={14} className="shrink-0 text-custom-text-300" />
                </button>
              ))
            ) : (
              <Empty>No active coaching cards.</Empty>
            )}
          </div>
        </Panel>
        <Panel
          icon={Users}
          title="Roster and approvals"
          hint={o.requests.length ? plural(o.requests.length, "pending request") : undefined}
          action={
            <Link className={linkStyle} href={base + "/roster"}>
              Open Roster
            </Link>
          }
        >
          <div>
            {o.requests.length ? (
              o.requests.slice(0, 3).map((player) => <RequestRow key={player.id} player={player} actions={actions} />)
            ) : (
              <div className={cn(row, "text-custom-text-300")}>
                <Check size={16} className={success} />
                No join requests waiting.
              </div>
            )}
          </div>
          {o.requests.length > 3 && (
            <button onClick={() => setDetail({ kind: "requests" })} className={cn(linkStyle, "self-start")}>
              See all {o.requests.length} requests
            </button>
          )}
          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            {groupPositions(o.groups.keys()).map((key) => (
              <button
                key={key}
                type="button"
                aria-haspopup="dialog"
                onClick={() => openPosition(key)}
                className="rounded-lg border border-custom-border-200 bg-custom-background-90 px-3 py-2.5 text-left hover:border-custom-primary-100/60 [[data-theme^=dark]_&]:bg-custom-background-100"
              >
                <strong className="block text-[18px] leading-6">{o.groups.get(key)!.length}</strong>
                <span className="block break-words text-[11.5px] text-custom-text-300">{positionName(key)}</span>
              </button>
            ))}
          </div>
          {!o.groups.size && <Empty>Add players to the roster to see position groups.</Empty>}
        </Panel>
        <Panel
          icon={Film}
          title="Behind on film"
          hint={`${plural(o.behind.length, "player")} with film left to review`}
          action={
            o.behind.length > 0 && (
              <button className={linkStyle} onClick={() => setDetail({ kind: "behind" })}>
                See all {o.behind.length}
              </button>
            )
          }
        >
          <div>
            {o.behind.length ? (
              o.behind
                .slice(0, 8)
                .map((item) => (
                  <BehindRow key={item.player.id} item={item} actions={actions} open={() => openPlayer(item.player)} />
                ))
            ) : (
              <Empty>No players are behind on film.</Empty>
            )}
          </div>
        </Panel>
        <Panel
          icon={Activity}
          title="Recent activity"
          className="@4xl:col-span-2 @7xl:col-[3] @7xl:row-[1/span_2]"
          action={
            <button className={linkStyle} onClick={() => setDetail({ kind: "activity" })}>
              View feed
            </button>
          }
        >
          <ActivityFeed activity={o.activity} {...{ filter, setFilter, base, openPlayer }} />
        </Panel>
      </div>
      {detail && (
        <Details
          {...{ detail, data, base, period, actions, openPosition, openPlayer, filter, setFilter }}
          overview={detailOverview}
          close={() => setDetail(null)}
        />
      )}
      {actions.confirmation}
    </div>
  );
}

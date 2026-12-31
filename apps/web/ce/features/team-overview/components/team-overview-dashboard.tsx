import { useEffect, useRef, useState } from "react";
import { beginWorkflow } from "@/helpers/workflow-diagnostics";
import { useOverviewActions } from "../hooks/use-overview-actions";
import type { ActivityType, Overview, OverviewData, Period, Player } from "../model";
import { buildOverview } from "../model";
import { OverviewActionDialog } from "./overview-action-dialog";
import type { OverviewDetail } from "./overview-details";
import { OverviewDetails } from "./overview-details";
import { OverviewMetrics } from "./overview-metrics";
import { BehindOnFilmPanel } from "./panels/behind-on-film-panel";
import { CardsByStagePanel } from "./panels/cards-by-stage-panel";
import { EventsPanel } from "./panels/events-panel";
import { RecentActivityPanel } from "./panels/recent-activity-panel";
import { RosterApprovalsPanel } from "./panels/roster-approvals-panel";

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

export function TeamOverviewDashboard({
  overview,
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
  const [detail, setDetail] = useState<OverviewDetail | null>(null);
  const detailOperation = useRef<ReturnType<typeof beginWorkflow>>(null);
  const openDetail = (value: OverviewDetail) => {
    detailOperation.current?.abandon();
    detailOperation.current = beginWorkflow(workspaceSlug, projectId, "coaching-card", "team-overview-drilldown");
    setDetail(value);
  };
  useEffect(() => {
    if (!detail) return;
    detailOperation.current?.complete();
    detailOperation.current = null;
  }, [detail]);
  useEffect(() => () => detailOperation.current?.abandon(), []);
  const actions = useOverviewActions(workspaceSlug, projectId, userId, refresh);
  const detailPosition = detail && "position" in detail ? detail.position : undefined;
  const detailOverview =
    detailPosition === undefined || detailPosition === position
      ? overview
      : buildOverview(data, period, detailPosition);
  const openPlayer = (player: Player) => {
    const group = detail?.kind === "position" ? detail.id : undefined;
    openDetail(
      player.requested_at ? { kind: "requests", position: group } : { kind: "player", id: player.id, position: group }
    );
  };
  const openPosition = (key: string) => openDetail({ kind: "position", id: key });

  return (
    <div className="flex w-full flex-col gap-4 p-4 @lg:p-6 @7xl:min-h-full">
      <OverviewMetrics
        overview={overview}
        hasSeasonStart={Boolean(data.season_start)}
        period={period}
        position={position}
        onOpen={(kind) => openDetail({ kind })}
      />
      <div className="grid gap-4 @4xl:grid-cols-2 @7xl:grow @7xl:grid-cols-[minmax(0,1.2fr)_repeat(2,minmax(0,1fr))]">
        <EventsPanel base={base} upcoming={data.upcoming_events} past={data.past_events} />
        <CardsByStagePanel
          base={base}
          stages={overview.stages}
          coaches={overview.coaches}
          activeCount={overview.activeCount}
          openStage={(id) => openDetail({ kind: "stage", id })}
          openCoach={(id) => openDetail({ kind: "coach", id })}
        />
        <RosterApprovalsPanel
          base={base}
          groups={overview.groups}
          requests={overview.requests}
          actions={actions}
          openPosition={openPosition}
          openRequests={() => openDetail({ kind: "requests" })}
        />
        <BehindOnFilmPanel
          behind={overview.behind}
          actions={actions}
          openPlayer={openPlayer}
          openBehind={() => openDetail({ kind: "behind" })}
        />
        <RecentActivityPanel
          activity={overview.activity}
          {...{ base, filter, setFilter, openPlayer }}
          openActivity={() => openDetail({ kind: "activity" })}
        />
      </div>
      {detail && (
        <OverviewDetails
          {...{ detail, data, base, period, actions, openPosition, openPlayer, filter, setFilter }}
          overview={detailOverview}
          close={() => setDetail(null)}
        />
      )}
      <OverviewActionDialog
        action={actions.action}
        busy={actions.busy}
        dismiss={actions.dismiss}
        submit={actions.submit}
      />
    </div>
  );
}

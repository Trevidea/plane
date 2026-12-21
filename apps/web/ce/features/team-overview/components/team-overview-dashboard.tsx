import { useState } from "react";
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
  const actions = useOverviewActions(workspaceSlug, projectId, userId, refresh);
  const detailPosition = detail && "position" in detail ? detail.position : undefined;
  const detailOverview =
    detailPosition === undefined || detailPosition === position
      ? overview
      : buildOverview(data, period, detailPosition);
  const openPlayer = (player: Player) => {
    const group = detail?.kind === "position" ? detail.id : undefined;
    setDetail(
      player.requested_at ? { kind: "requests", position: group } : { kind: "player", id: player.id, position: group }
    );
  };
  const openPosition = (key: string) => setDetail({ kind: "position", id: key });

  return (
    <div className="flex w-full flex-col gap-4 p-4 @lg:p-6 @7xl:min-h-full">
      <OverviewMetrics
        overview={overview}
        hasSeasonStart={Boolean(data.season_start)}
        period={period}
        position={position}
        onOpen={(kind) => setDetail({ kind })}
      />
      <div className="grid gap-4 @4xl:grid-cols-2 @7xl:grow @7xl:grid-cols-[minmax(0,1.2fr)_repeat(2,minmax(0,1fr))]">
        <EventsPanel base={base} upcoming={data.upcoming_events} past={data.past_events} />
        <CardsByStagePanel
          base={base}
          stages={overview.stages}
          coaches={overview.coaches}
          activeCount={overview.activeCount}
          openStage={(id) => setDetail({ kind: "stage", id })}
          openCoach={(id) => setDetail({ kind: "coach", id })}
        />
        <RosterApprovalsPanel
          base={base}
          groups={overview.groups}
          requests={overview.requests}
          actions={actions}
          openPosition={openPosition}
          openRequests={() => setDetail({ kind: "requests" })}
        />
        <BehindOnFilmPanel
          behind={overview.behind}
          actions={actions}
          openPlayer={openPlayer}
          openBehind={() => setDetail({ kind: "behind" })}
        />
        <RecentActivityPanel
          activity={overview.activity}
          {...{ base, filter, setFilter, openPlayer }}
          openActivity={() => setDetail({ kind: "activity" })}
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

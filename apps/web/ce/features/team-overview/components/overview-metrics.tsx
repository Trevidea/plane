import { Film, Layers, User, Users } from "lucide-react";
import { positionName } from "@/plane-web/features/roster/utils/roster-group-positions";
import type { Overview, Period } from "../model";
import { percentage, periods, plural, rate } from "../model";
import { age } from "../utils/format-age";
import { Metric, warning } from "./overview-ui";

type Props = {
  overview: Pick<Overview, "players" | "linked" | "requests" | "assigned" | "activeCount" | "film" | "priorFilm">;
  hasSeasonStart: boolean;
  period: Period;
  position: string | null;
  onOpen: (kind: "roster" | "requests" | "assigned" | "film") => void;
};

export function OverviewMetrics({ overview: o, hasSeasonStart, period, position, onOpen }: Props) {
  const filmHint =
    period === "season" && !hasSeasonStart
      ? "All program assignments"
      : o.priorFilm.total
        ? `${percentage(o.priorFilm)} ${period === "today" ? "yesterday" : period === "week" ? "last week" : "in the prior 30 days"}`
        : o.film.total
          ? `${o.film.reviewed} of ${o.film.total} assignments reviewed`
          : "No film assigned in this period";
  return (
    <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4 @4xl:gap-4">
      <Metric
        icon={Users}
        iconColor="bg-custom-primary-100/10 text-custom-primary-100"
        title="Players on roster"
        value={o.players.length}
        unit={position === null ? "" : positionName(position)}
        hint={`${plural(o.linked, "linked account")} · ${o.players.length - o.linked} not linked`}
        onClick={() => onOpen("roster")}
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
        onClick={() => onOpen("requests")}
      />
      <Metric
        icon={Layers}
        iconColor="bg-violet-500/10 text-violet-700 [[data-theme^=dark]_&]:text-violet-300"
        title="Cards assigned"
        value={o.assigned.length}
        unit={periods[period].toLowerCase()}
        hint={`${o.activeCount} active right now`}
        onClick={() => onOpen("assigned")}
      />
      <Metric
        icon={Film}
        iconColor="bg-emerald-500/10 text-emerald-700 [[data-theme^=dark]_&]:text-emerald-300"
        title="Film reviewed"
        value={percentage(o.film)}
        unit="of assigned film cards"
        hint={filmHint}
        progress={rate(o.film)}
        onClick={() => onOpen("film")}
      />
    </div>
  );
}

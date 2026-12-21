import Link from "next/link";
import { BarChart3, ChevronRight } from "lucide-react";
import { cn } from "@plane/utils";
import type { Overview } from "../../model";
import { plural } from "../../model";
import { Bar, Empty, hoverRow, Initials, linkStyle, meta, Panel } from "../overview-ui";

type Props = Pick<Overview, "stages" | "coaches" | "activeCount"> & {
  base: string;
  openStage: (id: string) => void;
  openCoach: (id: string) => void;
};

export function CardsByStagePanel({ base, stages, coaches, activeCount, openStage, openCoach }: Props) {
  const max = Math.max(1, ...stages.map((stage) => stage.cards.length));
  return (
    <Panel
      icon={BarChart3}
      title="Cards by stage"
      hint={`${plural(activeCount, "active card")}`}
      action={
        <Link className={linkStyle} href={base + "/issues"}>
          Open Cards
        </Link>
      }
    >
      {stages.length ? (
        stages.map((stage) => (
          <Bar
            key={stage.id}
            label={stage.name}
            color={stage.color}
            value={stage.cards.length}
            width={(100 * stage.cards.length) / max}
            onClick={() => openStage(stage.id)}
          />
        ))
      ) : (
        <Empty>No card stages configured yet.</Empty>
      )}
      <h3 className="mb-1 mt-3.5 border-t border-custom-border-200 pt-2.5 text-[12.5px] text-custom-text-300">
        Active cards by coach
      </h3>
      <div className="max-h-48 overflow-y-auto">
        {coaches.length ? (
          coaches.map(([id, coach]) => (
            <button key={id} className={cn(hoverRow, "min-h-[38px]")} onClick={() => openCoach(id)}>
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
  );
}

import Link from "next/link";
import { cn } from "@plane/utils";
import { cardPeekUrl } from "@/components/issues/peek-overview/coaching-card/model";
import type { Activity, ActivityType, Player } from "../model";
import { activityTypes } from "../model";
import { age, shortAge } from "../utils/format-age";
import { Empty, hoverRow, Initials, meta } from "./overview-ui";

export type ActivityFeedProps = {
  activity: Activity[];
  filter: ActivityType;
  setFilter: (value: ActivityType) => void;
  base: string;
  openPlayer: (p: Player) => void;
  expanded?: boolean;
};

export function ActivityFeed({ activity, filter, setFilter, base, openPlayer, expanded = false }: ActivityFeedProps) {
  const items = activity.filter((item) => filter === "All" || item.type === filter).slice(0, 100);
  return (
    <>
      <div className="mb-1 flex flex-wrap gap-1.5" aria-label="Activity type" role="group">
        {activityTypes.map((type) => (
          <button
            key={type}
            aria-pressed={filter === type}
            onClick={() => setFilter(type)}
            className={cn(
              "h-[26px] rounded-full border border-custom-border-300 px-2.5 text-[12px]",
              filter === type
                ? "bg-custom-text-100 font-semibold text-custom-background-100"
                : "text-custom-text-200 hover:bg-custom-background-80"
            )}
          >
            {type}
          </button>
        ))}
      </div>
      {!items.length && <Empty>No recent {filter === "All" ? "" : filter.toLowerCase()} activity.</Empty>}
      <div className={cn(!expanded && "@7xl:grow @7xl:overflow-y-auto @7xl:[contain:size]")}>
        {items.map(({ actor, action, subject, date, card, player }, i) => {
          const className = cn(hoverRow, !expanded && i >= 8 && "hidden @7xl:flex");
          const content = (
            <>
              <Initials name={actor} />
              <span
                className={cn("min-w-0 flex-1 font-medium", expanded ? "break-words" : "truncate")}
                title={`${actor} ${action} ${subject}`}
              >
                {actor} <span className="font-normal text-custom-text-300">{action}</span> {subject}
              </span>
              <time dateTime={date} title={age(date)} className={meta}>
                {shortAge(date)}
              </time>
            </>
          );
          return card ? (
            <Link className={className} key={i} href={cardPeekUrl(base + "/issues", card.id)}>
              {content}
            </Link>
          ) : (
            <button key={i} className={className} onClick={() => player && openPlayer(player)}>
              {content}
            </button>
          );
        })}
      </div>
    </>
  );
}

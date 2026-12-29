import { useState } from "react";
import { format, parseISO } from "date-fns";
import Link from "next/link";
import { CalendarDays, ChevronRight } from "lucide-react";
import { cn } from "@plane/utils";
import type { ScheduledEvent } from "../../model";
import { interactiveRow, linkStyle, meta, Panel } from "../overview-ui";

const PREVIEW_COUNT = 4;

function EventList({ base, period, events }: { base: string; period: "Upcoming" | "Past"; events: ScheduledEvent[] }) {
  const [expanded, setExpanded] = useState(false);
  const label = period.toLowerCase();
  const listId = `team-overview-${label}-events`;
  const visibleEvents = expanded ? events : events.slice(0, PREVIEW_COUNT);

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold">
          {period} events
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[11px] tabular-nums",
              period === "Upcoming"
                ? "bg-custom-primary-100/10 text-custom-primary-100"
                : "bg-custom-background-80 text-custom-text-300"
            )}
          >
            {events.length}
          </span>
        </h3>
        {events.length > PREVIEW_COUNT && (
          <button
            type="button"
            className={linkStyle}
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? `Show fewer ${label} events` : `Show all ${events.length} ${label} events`}
          </button>
        )}
      </div>
      {events.length ? (
        <ul id={listId} className="mt-2 divide-y divide-custom-border-200">
          {visibleEvents.map((event) => (
            <li key={event.id} className="min-w-0">
              <Link
                href={`${base}/${event.archived_at ? "archives/" : ""}issues/${event.id}/`}
                className={cn("flex items-center gap-2 py-2", interactiveRow)}
              >
                <span
                  aria-hidden
                  className={cn(
                    "grid size-9 shrink-0 place-content-center rounded-md text-center",
                    period === "Upcoming"
                      ? "bg-custom-primary-100/10 text-custom-primary-100"
                      : "bg-custom-background-80/60 text-custom-text-200"
                  )}
                >
                  <span className="text-[9px] font-semibold uppercase leading-3">
                    {format(parseISO(event.event_date), "MMM")}
                  </span>
                  <span className="text-sm font-semibold leading-4 tabular-nums">
                    {format(parseISO(event.event_date), "d")}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium" title={event.name}>
                    {event.name}
                  </span>
                  <span className={cn(meta, "block")}>
                    {[
                      event.category,
                      format(parseISO(event.event_date), "MMM d, yyyy"),
                      event.start_time && format(parseISO(event.start_time), "p"),
                      event.state_group === "cancelled" && "Cancelled",
                      event.archived_at && "Archived",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <ChevronRight aria-hidden="true" size={14} className="shrink-0 text-custom-text-300" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cn(meta, "mt-1")}>No {label} events.</p>
      )}
    </div>
  );
}

export function EventsPanel({
  base,
  upcoming = [],
  past = [],
}: {
  base: string;
  upcoming?: ScheduledEvent[];
  past?: ScheduledEvent[];
}) {
  return (
    <Panel
      icon={CalendarDays}
      title="Events"
      className="@container/events"
      scrollable
      action={
        <Link href={base + "/team-activity"} className={linkStyle}>
          Open calendar
        </Link>
      }
    >
      <div className={cn("grid items-start gap-4", upcoming.length > 0 && past.length > 0 && "@lg/events:grid-cols-2")}>
        <EventList base={base} period="Upcoming" events={upcoming} />
        <EventList base={base} period="Past" events={past} />
      </div>
    </Panel>
  );
}

import { cn } from "@plane/utils";
import { ACTIVITY_TYPES } from "./activity-types";
import { useTasksEnabled } from "./event-filters";

export function ActivityLegend({ className }: { className?: string }) {
  const activities = useTasksEnabled() ? Object.values(ACTIVITY_TYPES) : [ACTIVITY_TYPES.scheduled_event];
  return (
    <div className={cn("flex items-center gap-4 text-xs text-custom-text-200", className)}>
      {activities.map(({ label, icon: Icon, color }) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <Icon className={cn("size-3.5", color)} aria-hidden="true" />
          {label}
        </span>
      ))}
    </div>
  );
}

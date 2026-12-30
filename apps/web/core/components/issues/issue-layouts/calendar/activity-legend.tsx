import { cn } from "@plane/utils";
import { ACTIVITY_TYPES } from "./activity-types";

export function ActivityLegend({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-4 text-xs text-custom-text-200", className)}>
      {Object.values(ACTIVITY_TYPES).map(({ label, icon: Icon, color }) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <Icon className={cn("size-3.5", color)} aria-hidden="true" />
          {label}
        </span>
      ))}
    </div>
  );
}

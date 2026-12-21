import { CalendarDays, CheckSquare } from "lucide-react";

export const ACTIVITY_TYPES = {
  scheduled_event: { label: "Scheduled event", plural: "Scheduled events", icon: CalendarDays, color: "text-blue-500" },
  task: { label: "Task", plural: "Tasks", icon: CheckSquare, color: "text-purple-500" },
} as const;

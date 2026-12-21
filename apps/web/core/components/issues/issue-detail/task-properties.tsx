"use client";

import type { ReactNode } from "react";
import { observer } from "mobx-react";
import { CalendarCheck2, Signal, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { TIssue } from "@plane/types";
import { cn, getDate, renderFormattedPayloadDate } from "@plane/utils";
import { DateDropdown } from "@/components/dropdowns/date";
import { PriorityDropdown } from "@/components/dropdowns/priority";
import { TaskAssignment } from "./task-assignment";

type Props = {
  issue: TIssue;
  workspaceSlug: string;
  projectId: string;
  disabled: boolean;
  onChange: (data: Partial<TIssue>) => void;
  compact?: boolean;
};

export const TaskProperties = observer(function TaskProperties({
  issue,
  workspaceSlug,
  projectId,
  disabled,
  onChange,
  compact,
}: Props) {
  const row = (Icon: LucideIcon, label: string, control: ReactNode) => (
    <div className={cn("flex min-h-8 items-center", compact ? "gap-2" : "gap-3")}>
      <div className={cn("flex shrink-0 items-center gap-1 text-sm text-custom-text-300", compact ? "w-2/5" : "w-1/4")}>
        <Icon className="size-4 shrink-0" />
        <span>{label}</span>
      </div>
      <div className="min-w-0 flex-1">{control}</div>
    </div>
  );

  return (
    <>
      {row(
        CalendarCheck2,
        "Due date",
        <DateDropdown
          value={issue.target_date}
          minDate={issue.start_date ? (getDate(issue.start_date) ?? undefined) : undefined}
          onChange={(date) => onChange({ target_date: date ? renderFormattedPayloadDate(date) : null })}
          placeholder="Add due date"
          disabled={disabled}
          buttonVariant="transparent-with-text"
          className="group w-full"
          buttonContainerClassName="w-full text-left"
          buttonClassName="text-sm"
          hideIcon
          clearIconClassName="size-3 hidden group-hover:inline"
        />
      )}
      {row(
        Users,
        "Assign to",
        <TaskAssignment
          issue={issue}
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          disabled={disabled}
          onChange={onChange}
        />
      )}
      {row(
        Signal,
        "Priority",
        <PriorityDropdown
          value={issue.priority ?? "none"}
          onChange={(priority) => onChange({ priority })}
          disabled={disabled}
          buttonVariant="background-with-text"
          className="w-fit"
          buttonClassName="whitespace-nowrap text-custom-text-100"
        />
      )}
    </>
  );
});

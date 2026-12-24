import type { ReactNode, Ref } from "react";
import { cn } from "@plane/utils";

export function KanbanColumn({
  header,
  children,
  collapsed,
  className,
  label,
  id,
  columnRef,
}: {
  header?: ReactNode;
  children?: ReactNode;
  collapsed?: boolean;
  className?: string;
  label?: string;
  id?: string;
  columnRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={columnRef}
      id={id}
      role={label ? "group" : undefined}
      aria-label={label}
      className={cn("group relative flex shrink-0 flex-col", !collapsed && "w-[350px]", className)}
    >
      {header && <div className="sticky top-0 z-[2] w-full shrink-0 bg-custom-background-90 py-1">{header}</div>}
      {!collapsed && children}
    </div>
  );
}

import type { ReactNode } from "react";
import { useState } from "react";
import { usePopper } from "react-popper";
import { Search } from "lucide-react";
import { Popover } from "@headlessui/react";
import type { IRosterPlayer, IRosterPlayerGroup } from "@plane/types";
import { Avatar, Checkbox, cn } from "@plane/ui";
import { getFileURL } from "@plane/utils";
import { UserGroupIcon } from "@/components/icons/user-group-icon";
import { playerPosition } from "../../utils/roster-group-positions";

export {
  groupPositions,
  playerPosition,
  positionColor,
  positionGroups,
  positionName,
} from "../../utils/roster-group-positions";

export const GROUP_COLORS = {
  "#3f76ff": "Blue",
  "#ef4444": "Red",
  "#22c55e": "Green",
  "#f97316": "Orange",
  "#a855f7": "Purple",
  "#eab308": "Yellow",
  "#06b6d4": "Cyan",
  "#ec4899": "Pink",
  "#737373": "Gray",
};

export type GroupView = {
  id: string;
  name: string;
  description: string;
  color: string;
  players: IRosterPlayer[];
  custom?: IRosterPlayerGroup;
};

export const playerClass = (player: IRosterPlayer) => player.class_year?.trim() || "";
export const classNameForYear = (value: string) => (/^\d{4}$/.test(value) ? `Class of ${value}` : value || "No class");

export const FIELD_STYLE =
  "w-full rounded-md border border-custom-border-200 bg-custom-background-100 px-3 py-2 text-sm text-custom-text-100 placeholder:text-custom-text-400";

export const plural = (count: number, label: string) => `${count} ${label}${count === 1 ? "" : "s"}`;

export const matchesPlayer = (player: IRosterPlayer, search: string, position: string) => {
  const query = search.trim().toLocaleLowerCase();
  return (
    (!position || playerPosition(player) === position) &&
    (player.player_name.toLocaleLowerCase().includes(query) ||
      playerPosition(player).toLocaleLowerCase() === query ||
      Boolean(query && player.jersey_number?.toLocaleLowerCase().includes(query.replace(/^#/, ""))))
  );
};

export const togglePlayers = (current: string[], ids: string[]) => {
  const checked = new Set(current);
  return ids.every((id) => checked.has(id))
    ? current.filter((id) => !ids.includes(id))
    : [...new Set([...current, ...ids])];
};

export const GroupSearch = ({
  value,
  onChange,
  label,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  autoFocus?: boolean;
}) => (
  <label className="relative block min-w-0">
    <Search
      size={15}
      aria-hidden="true"
      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-custom-text-400"
    />
    <input
      type="search"
      autoFocus={autoFocus}
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(FIELD_STYLE, "py-1.5 pl-8")}
    />
  </label>
);

export const PositionFilters = ({
  positions,
  value,
  onChange,
}: {
  positions: string[];
  value: string;
  onChange: (value: string) => void;
}) => (
  <div role="group" aria-label="Filter by position" className="flex flex-wrap gap-1.5">
    {["", ...positions].map((position) => (
      <button
        key={position}
        type="button"
        aria-pressed={position === value}
        onClick={() => onChange(position)}
        className={cn(
          "rounded-md border border-custom-border-200 px-2.5 py-1 text-xs font-medium text-custom-text-300 hover:bg-custom-background-90",
          position === value && "border-custom-primary-300/40 bg-custom-primary-100/10 text-custom-primary-300"
        )}
      >
        {position || "All"}
      </button>
    ))}
  </div>
);

export const GroupIcon = ({ color, size = 22 }: { color: string; size?: number }) => (
  <span
    className="grid shrink-0 place-items-center rounded border border-custom-border-200 bg-custom-background-90 text-custom-text-300"
    style={{ width: size, height: size, color }}
  >
    <UserGroupIcon style={{ width: "60%", height: "60%" }} />
  </span>
);

export const GroupChip = ({ children, title }: { children: ReactNode; title?: string }) => (
  <span
    title={title}
    className="inline-flex h-6 max-w-44 shrink-0 items-center gap-1.5 rounded border border-custom-border-200 px-2 text-xs text-custom-text-300"
  >
    {children}
  </span>
);

export const PlayerAvatar = ({ player }: { player: IRosterPlayer }) => (
  <Avatar name={player.player_name} src={getFileURL(player.account_avatar_url ?? "")} size="sm" />
);

export const PlayerStack = ({ players, limit = 4 }: { players: IRosterPlayer[]; limit?: number }) => (
  <div className="flex shrink-0 items-center -space-x-1.5" aria-hidden="true">
    {players.slice(0, limit).map((player) => (
      <span key={player.id} className="rounded-full bg-custom-background-100 ring-1 ring-custom-background-100">
        <PlayerAvatar player={player} />
      </span>
    ))}
    {players.length > limit && (
      <span className="grid size-6 place-items-center rounded-full border border-custom-border-200 bg-custom-background-80 text-[10px] text-custom-text-200">
        +{players.length - limit}
      </span>
    )}
  </div>
);

export const GroupCheckbox = ({ mixed, ...props }: React.ComponentProps<typeof Checkbox> & { mixed?: boolean }) => (
  <Checkbox
    {...props}
    indeterminate={mixed}
    aria-checked={mixed ? "mixed" : props.checked}
    ref={(node) => {
      if (node) node.indeterminate = Boolean(mixed);
    }}
  />
);

export const GroupPopover = ({
  label,
  children,
  align = "right",
}: {
  label: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: "left" | "right";
}) => {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const { styles, attributes } = usePopper(trigger, panel, {
    placement: align === "right" ? "bottom-end" : "bottom-start",
    strategy: "fixed",
    modifiers: [
      { name: "offset", options: { offset: [0, 4] } },
      { name: "preventOverflow", options: { padding: 8 } },
    ],
  });
  return (
    <Popover className="relative shrink-0">
      {({ close }) => (
        <>
          <Popover.Button
            ref={setTrigger}
            className="flex h-7 items-center gap-1.5 rounded border border-custom-border-200 px-2 text-xs font-medium text-custom-text-200 hover:bg-custom-background-90"
          >
            {label}
          </Popover.Button>
          <Popover.Panel
            ref={setPanel}
            style={styles.popper}
            {...attributes.popper}
            className="z-20 max-h-[60vh] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-custom-border-200 bg-custom-background-100 p-1.5 text-sm shadow-custom-shadow-lg"
          >
            {typeof children === "function" ? children(close) : children}
          </Popover.Panel>
        </>
      )}
    </Popover>
  );
};

export const MenuHeading = ({ children }: { children: ReactNode }) => (
  <p className="px-2 pb-1 pt-2 text-xs font-medium text-custom-text-400">{children}</p>
);

export const FilterOption = ({
  label,
  checked,
  onChange,
  count,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
  count?: number;
}) => (
  <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs text-custom-text-200 hover:bg-custom-background-90">
    <GroupCheckbox checked={checked} onChange={onChange} />
    <span className="flex-1">{label}</span>
    {count !== undefined && <span className="tabular-nums text-custom-text-400">{count}</span>}
  </label>
);

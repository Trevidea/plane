import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  Link2,
  ListFilter,
  PanelRight,
  Plus,
  Trash2,
  UserRound,
  UsersRound,
} from "lucide-react";
import type { IRosterPlayer, IRosterPlayerGroup } from "@plane/types";
import { Button, CustomMenu, cn } from "@plane/ui";
import { RosterGroupToolbar } from "../roster-views";
import {
  FilterOption,
  GroupChip,
  GroupIcon,
  GroupPopover,
  GroupSearch,
  MenuHeading,
  PlayerAvatar,
  PlayerStack,
  classNameForYear,
  groupPositions,
  matchesPlayer,
  playerClass,
  playerPosition,
  positionColor,
  positionGroups,
  positionName,
  togglePlayers,
} from "./group-controls";
import type { GroupView } from "./group-controls";
import { groupDate } from "./group-overview";

const GROUP_BY = { position: "Position", class: "Class", none: "None" };
const PROPERTIES = { pos: "Position", cls: "Class", groups: "Other groups" };
type GroupBy = keyof typeof GROUP_BY;
type Property = keyof typeof PROPERTIES;
export type MembershipAction = "add" | "copy" | "move" | "remove";

export const useGroupMemberDisplay = () => {
  const [panel, setPanel] = useState(true);
  const [groupBy, setGroupBy] = useState<GroupBy>("position");
  const [properties, setProperties] = useState<string[]>(Object.keys(PROPERTIES));
  return { panel, setPanel, groupBy, setGroupBy, properties, setProperties };
};

const GroupSwitcher = ({
  active,
  groups,
  groupHref,
}: {
  active: GroupView;
  groups: GroupView[];
  groupHref: (group: GroupView) => string;
}) => {
  const [query, setQuery] = useState("");
  const filtered = groups.filter((group) => group.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return (
    <GroupPopover
      align="left"
      label={
        <>
          <GroupIcon color={active.color} size={18} />
          <span className="max-w-48 truncate text-sm">{active.name}</span>
          <ChevronDown size={12} />
        </>
      }
    >
      {(close) => (
        <>
          <GroupSearch value={query} onChange={setQuery} label="Search groups" />
          {[true, false].map((custom) => {
            const items = filtered.filter((group) => Boolean(group.custom) === custom);
            return (
              items.length > 0 && (
                <div key={String(custom)}>
                  <MenuHeading>{custom ? "Custom groups" : "Position groups"}</MenuHeading>
                  {items.map((group) => (
                    <Link
                      key={group.id}
                      href={groupHref(group)}
                      aria-current={active.id === group.id ? "page" : undefined}
                      onClick={() => {
                        setQuery("");
                        close();
                      }}
                      className={cn(
                        "flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-custom-background-90",
                        active.id === group.id && "bg-custom-background-80"
                      )}
                    >
                      <GroupIcon color={group.color} size={18} />
                      <span className="flex-1 truncate">{group.name}</span>
                      <span className="text-custom-text-400">{group.players.length}</span>
                    </Link>
                  ))}
                </div>
              )
            );
          })}
          {!filtered.length && <p className="p-2 text-xs text-custom-text-400">No groups match.</p>}
        </>
      )}
    </GroupPopover>
  );
};

const GroupDetails = ({
  group,
  busy,
  copyLink,
  onDelete,
}: {
  group: GroupView;
  busy: boolean;
  copyLink: () => void;
  onDelete: () => void;
}) => {
  const composition = positionGroups(group.players);
  return (
    <aside
      aria-label="Group details"
      className="order-first shrink-0 border-b border-custom-border-200 px-5 py-4 @4xl/groups:order-none @4xl/groups:w-[340px] @4xl/groups:overflow-y-auto @4xl/groups:border-b-0 @4xl/groups:border-l @7xl/groups:w-[380px]"
    >
      <div className="mb-3 flex items-center gap-1.5 text-xs text-custom-text-400">
        <span className="flex-1">{group.custom ? "Group details" : "Position group"}</span>
        <button
          type="button"
          aria-label="Copy group link"
          onClick={copyLink}
          className="grid size-7 place-items-center rounded hover:bg-custom-background-90"
        >
          <Link2 size={15} />
        </button>
        {group.custom && (
          <button
            type="button"
            aria-label="Delete group"
            onClick={onDelete}
            disabled={busy}
            className="grid size-7 place-items-center rounded hover:bg-custom-background-90 hover:text-red-500"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
      <div className="flex items-center gap-2.5">
        <GroupIcon color={group.color} size={28} />
        <h1 className="min-w-0 break-words text-lg font-semibold">{group.name}</h1>
      </div>
      {group.description && (
        <p className="mb-4 mt-2 whitespace-pre-wrap break-words text-sm text-custom-text-300">{group.description}</p>
      )}
      <dl className="mt-3 grid grid-cols-[minmax(7rem,0.85fr)_minmax(0,1.2fr)] items-center gap-y-2 text-xs">
        {group.custom && (
          <>
            <dt className="flex items-center gap-2 text-custom-text-400">
              <UserRound size={14} /> Created by
            </dt>
            <dd className="min-w-0 break-words text-custom-text-300">{group.custom.created_by_name || "Unknown"}</dd>
          </>
        )}
        <dt className="flex items-center gap-2 text-custom-text-400">
          <UsersRound size={14} /> Players
        </dt>
        <dd className="flex items-center gap-2">
          <PlayerStack players={group.players} limit={3} />
          {group.players.length}
        </dd>
        {group.custom && (
          <>
            <dt className="flex items-center gap-2 text-custom-text-400">
              <CalendarDays size={14} /> Created
            </dt>
            <dd className="text-custom-text-300">{groupDate(group.custom.created_at, true)}</dd>
          </>
        )}
      </dl>
      <div className="mt-5 border-t border-custom-border-200 pt-4">
        <h2 className="mb-3 text-sm font-medium">Players by position</h2>
        {groupPositions(composition.keys()).map((position) => {
          const count = composition.get(position)?.length ?? 0;
          return (
            <div key={position} className="flex min-h-6 items-center gap-2 text-xs text-custom-text-300">
              <span className="w-28 truncate" title={positionName(position)}>
                {positionName(position)}
              </span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-custom-background-80" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-custom-primary-100"
                  style={{ width: `${(100 * count) / group.players.length}%` }}
                />
              </span>
              <span className="w-5 text-right font-medium tabular-nums text-custom-text-100">{count}</span>
            </div>
          );
        })}
        {!group.players.length && <p className="text-xs text-custom-text-400">No players yet.</p>}
      </div>
    </aside>
  );
};

type Props = {
  href: string;
  groupHref: (group: GroupView) => string;
  group: GroupView;
  groups: GroupView[];
  busy: boolean;
  display: ReturnType<typeof useGroupMemberDisplay>;
  quickActions: (group: GroupView) => React.ReactNode;
  copyLink: () => void;
  onAdd: () => void;
  onDelete: () => void;
  onPlayer: (id: string) => void;
  onCreate: (ids: string[]) => void;
  onMembership: (action: MembershipAction, group: IRosterPlayerGroup, ids: string[]) => Promise<boolean>;
};

export const GroupMembers = ({
  href,
  groupHref,
  group,
  groups,
  busy,
  display,
  quickActions,
  copyLink,
  onAdd,
  onDelete,
  onPlayer,
  onCreate,
  onMembership,
}: Props) => {
  const { panel, setPanel, groupBy, setGroupBy, properties, setProperties } = display;
  const [search, setSearch] = useState("");
  const [positions, setPositions] = useState<string[]>([]);
  const [classes, setClasses] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const positionOptions = groupPositions(new Set(group.players.map(playerPosition)));
  const classOptions = [...new Set(group.players.map(playerClass))].sort((a, b) =>
    classNameForYear(a).localeCompare(classNameForYear(b))
  );
  const visible = group.players.filter(
    (player) =>
      matchesPlayer(player, search, "") &&
      (!positions.length || positions.includes(playerPosition(player))) &&
      (!classes.length || classes.includes(playerClass(player)))
  );
  const filters = positions.length + classes.length;
  const visiblePositions = positionGroups(visible);
  const rosterSections: { id: string; label: string; color?: string; players: IRosterPlayer[] }[] =
    groupBy === "position"
      ? groupPositions(visiblePositions.keys()).map((position) => ({
          id: position,
          label: positionName(position),
          color: positionColor(position),
          players: visiblePositions.get(position) ?? [],
        }))
      : groupBy === "class"
        ? classOptions
            .map((value) => ({
              id: value,
              label: classNameForYear(value),
              players: visible.filter((player) => playerClass(player) === value),
            }))
            .filter((section) => section.players.length)
        : [{ id: "all", label: "All players", players: visible }];
  const destinations = groups.flatMap((target) => (target.custom && target.id !== group.id ? [target.custom] : []));

  const destinationItems = (action: MembershipAction, playerId: string) => (
    <>
      {destinations.map((target) => (
        <CustomMenu.MenuItem key={target.id} onClick={() => void onMembership(action, target, [playerId])}>
          <span className="flex items-center gap-2">
            <GroupIcon color={target.color} size={18} />
            <span className="flex-1 truncate">{target.name}</span>
            {target.player_ids.includes(playerId) && <span className="text-custom-text-400">Already in group</span>}
          </span>
        </CustomMenu.MenuItem>
      ))}
      {action !== "move" && (
        <CustomMenu.MenuItem onClick={() => onCreate([playerId])}>
          <span className="flex items-center gap-2">
            <Plus size={14} /> New group with this player
          </span>
        </CustomMenu.MenuItem>
      )}
    </>
  );

  return (
    <>
      <RosterGroupToolbar
        navigation={
          <>
            <Link
              href={href}
              aria-label="Back to groups"
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-custom-border-200 px-2 text-xs font-medium text-custom-text-200 hover:bg-custom-background-90 hover:text-custom-text-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Back
            </Link>
            <GroupSwitcher active={group} groups={groups} groupHref={groupHref} />
          </>
        }
      >
        <GroupSearch value={search} onChange={setSearch} label="Search players" />
        <GroupPopover
          label={
            <>
              <ListFilter size={14} /> Filters{" "}
              {filters > 0 && <span className="rounded-full bg-custom-primary-100 px-1.5 text-white">{filters}</span>}
              <ChevronDown size={12} />
            </>
          }
        >
          <MenuHeading>Position</MenuHeading>
          {positionOptions.map((position) => (
            <FilterOption
              key={position}
              label={positionName(position)}
              checked={positions.includes(position)}
              onChange={() => setPositions((values) => togglePlayers(values, [position]))}
            />
          ))}
          <MenuHeading>Class</MenuHeading>
          {classOptions.map((value) => (
            <FilterOption
              key={value}
              label={classNameForYear(value)}
              checked={classes.includes(value)}
              onChange={() => setClasses((values) => togglePlayers(values, [value]))}
            />
          ))}
          {filters > 0 && (
            <Button
              className="m-1"
              size="sm"
              variant="neutral-primary"
              onClick={() => {
                setPositions([]);
                setClasses([]);
              }}
            >
              Clear filters
            </Button>
          )}
        </GroupPopover>
        <GroupPopover
          label={
            <>
              Display <ChevronDown size={12} />
            </>
          }
        >
          <MenuHeading>Group by</MenuHeading>
          {Object.entries(GROUP_BY).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-custom-background-90"
            >
              <input
                type="radio"
                name="member-group-by"
                checked={groupBy === key}
                onChange={() => {
                  setGroupBy(key as GroupBy);
                  setCollapsed([]);
                }}
              />
              {label}
            </label>
          ))}
          <MenuHeading>Display properties</MenuHeading>
          {Object.entries(PROPERTIES).map(([key, label]) => (
            <FilterOption
              key={key}
              label={label}
              checked={properties.includes(key)}
              onChange={() => setProperties((values) => togglePlayers(values, [key as Property]))}
            />
          ))}
        </GroupPopover>
        {group.custom && (
          <Button variant="primary" size="sm" prependIcon={<Plus />} onClick={onAdd} disabled={busy}>
            Add players
          </Button>
        )}
        <button
          type="button"
          aria-label="Group details"
          aria-pressed={panel}
          title="Group details"
          onClick={() => setPanel(!panel)}
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded text-custom-text-300 hover:bg-custom-background-90",
            panel && "bg-custom-background-80 text-custom-text-100"
          )}
        >
          <PanelRight size={16} />
        </button>
        {quickActions(group)}
      </RosterGroupToolbar>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto @4xl/groups:flex-row @4xl/groups:overflow-hidden">
        <section aria-label={`${group.name} players`} className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {rosterSections.map((section) => {
              if (!section.players.length) return null;
              const isCollapsed = collapsed.includes(section.id);
              return (
                <section key={`${groupBy}:${section.id}`} aria-label={section.label}>
                  <div className="sticky top-0 z-[2] flex h-10 items-center gap-3 border-b border-custom-border-200 bg-custom-background-90 px-4">
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={() => setCollapsed((values) => togglePlayers(values, [section.id]))}
                      className="flex h-full min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium"
                    >
                      {section.color && (
                        <span className="size-1.5 rounded-full" style={{ backgroundColor: section.color }} />
                      )}
                      <span className="truncate">{section.label}</span>
                      <span className="text-xs tabular-nums text-custom-text-400">{section.players.length}</span>
                      <ChevronDown
                        size={14}
                        className={cn("ml-auto text-custom-text-400", isCollapsed && "-rotate-90")}
                      />
                    </button>
                  </div>
                  {!isCollapsed &&
                    section.players.map((player) => {
                      const otherGroups = groups.filter(
                        (target) => target.id !== group.id && target.custom?.player_ids.includes(player.id)
                      );
                      const custom = group.custom;
                      return (
                        <div
                          key={player.id}
                          className="flex min-h-11 flex-wrap items-center gap-2 border-b border-custom-border-200 px-4 py-1.5 text-sm hover:bg-custom-background-90 sm:flex-nowrap"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="w-8 shrink-0 font-mono text-xs text-custom-text-400">
                              {player.jersey_number ? `#${player.jersey_number}` : "—"}
                            </span>
                            <PlayerAvatar player={player} />
                            <button
                              type="button"
                              onClick={() => onPlayer(player.id)}
                              className="truncate text-left font-medium hover:underline"
                            >
                              {player.player_name}
                            </button>
                          </div>
                          <div className="flex min-w-0 items-center gap-1.5">
                            {properties.includes("groups") && (
                              <div className="hidden items-center gap-1.5 @2xl/groups:flex">
                                {otherGroups.slice(0, 2).map((item) => (
                                  <GroupChip key={item.id} title={item.name}>
                                    <span className="max-w-28 truncate">{item.name}</span>
                                  </GroupChip>
                                ))}
                                {otherGroups.length > 2 && (
                                  <GroupChip title={otherGroups.map((item) => item.name).join(", ")}>
                                    +{otherGroups.length - 2}
                                  </GroupChip>
                                )}
                              </div>
                            )}
                            {properties.includes("pos") && player.position && (
                              <GroupChip>
                                <span className="max-w-28 truncate">{positionName(playerPosition(player))}</span>
                              </GroupChip>
                            )}
                            {properties.includes("cls") && playerClass(player) && (
                              <GroupChip>
                                <CalendarDays size={12} />
                                {playerClass(player)}
                              </GroupChip>
                            )}
                          </div>
                          <CustomMenu
                            ellipsis
                            noBorder
                            ariaLabel={`Actions for ${player.player_name}`}
                            closeOnSelect
                            disabled={busy}
                            placement="bottom-end"
                          >
                            <CustomMenu.MenuItem onClick={() => onPlayer(player.id)}>Open player</CustomMenu.MenuItem>
                            <CustomMenu.SubMenu trigger="Add to another group" placement="left-start">
                              {destinationItems(custom ? "copy" : "add", player.id)}
                            </CustomMenu.SubMenu>
                            {custom && (
                              <>
                                <CustomMenu.SubMenu
                                  trigger="Move to group"
                                  placement="left-start"
                                  disabled={!destinations.length}
                                >
                                  {destinationItems("move", player.id)}
                                </CustomMenu.SubMenu>
                                <CustomMenu.MenuItem
                                  className="text-red-500"
                                  onClick={() => void onMembership("remove", custom, [player.id])}
                                >
                                  Remove from group
                                </CustomMenu.MenuItem>
                              </>
                            )}
                          </CustomMenu>
                        </div>
                      );
                    })}
                </section>
              );
            })}
            {!visible.length && (
              <div className="flex flex-col items-center gap-3 px-4 py-24 text-center">
                <GroupIcon color={group.color} size={44} />
                <h2 className="text-base font-semibold">
                  {group.players.length ? "No players match" : `No players in ${group.name} yet`}
                </h2>
                <p className="text-sm text-custom-text-300">
                  {group.players.length
                    ? "Clear the search or filters to see everyone."
                    : "Add players individually or by position."}
                </p>
                {!group.players.length && group.custom && (
                  <Button size="sm" variant="primary" prependIcon={<Plus />} onClick={onAdd}>
                    Add players
                  </Button>
                )}
              </div>
            )}
          </div>
        </section>
        {panel && <GroupDetails group={group} busy={busy} copyLink={copyLink} onDelete={onDelete} />}
      </div>
    </>
  );
};

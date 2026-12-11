import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  List,
  ListFilter,
  Plus,
  Repeat2,
  Search,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import type { IRosterGroupDetails, IRosterGroupsResponse } from "@plane/types";
import { Breadcrumbs, Button, CustomMenu, Header, cn } from "@plane/ui";
import { AppHeader } from "@/components/core/app-header";
import { UserGroupIcon } from "@/components/icons/user-group-icon";
import { CommonProjectBreadcrumbs } from "@/plane-web/components/breadcrumbs/common";
import {
  FilterOption,
  GroupChip,
  GroupIcon,
  GroupPopover,
  GroupSearch,
  MenuHeading,
  PlayerStack,
  togglePlayers,
} from "./group-controls";
import type { GroupView } from "./group-controls";

type Managers = IRosterGroupsResponse["managers"];
const SORT_LABELS = { recent: "Created date", name: "Name", size: "Players" };
const SECTIONS = ["Custom groups", "Position groups"] as const;

export const useGroupOverview = () => {
  const [layout, setLayout] = useState<"list" | "gallery">("list");
  const [sort, setSort] = useState<keyof typeof SORT_LABELS>("recent");
  const [showPositions, setShowPositions] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [coaches, setCoaches] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  return {
    layout,
    setLayout,
    sort,
    setSort,
    showPositions,
    setShowPositions,
    searchOpen,
    setSearchOpen,
    search,
    setSearch,
    coaches,
    setCoaches,
    collapsed,
    setCollapsed,
  };
};

export const GroupPageHeader = ({
  workspaceSlug,
  projectId,
  href,
  active,
  count,
  children,
}: {
  workspaceSlug: string;
  projectId: string;
  href: string;
  active?: ReactNode;
  count?: number;
  children?: ReactNode;
}) => (
  <AppHeader
    autoHeight
    header={
      <Header className="roster-surface min-w-0 flex-wrap !gap-y-2">
        <Header.LeftItem className="min-w-0 max-w-full flex-wrap">
          <Breadcrumbs className="min-w-0">
            <CommonProjectBreadcrumbs workspaceSlug={workspaceSlug} projectId={projectId} />
          </Breadcrumbs>
          <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-custom-text-400" />
          <Link
            href={href}
            aria-current={active ? undefined : "page"}
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-custom-text-200 hover:text-custom-text-100"
          >
            <UserGroupIcon className="size-4" /> Groups
          </Link>
          {active ? (
            <>
              <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-custom-text-400" />
              {active}
            </>
          ) : (
            count !== undefined && (
              <span className="rounded-full bg-custom-background-80 px-2 py-0.5 text-xs tabular-nums text-custom-text-300">
                {count}
              </span>
            )
          )}
        </Header.LeftItem>
        {children && (
          <Header.RightItem className="min-w-0 flex-wrap items-center justify-start gap-2">{children}</Header.RightItem>
        )}
      </Header>
    }
  />
);

export const GroupManagerControl = ({
  group,
  managers,
  busy,
  onChange,
}: {
  group: GroupView;
  managers: Managers;
  busy: boolean;
  onChange: (details: Partial<IRosterGroupDetails>) => void;
}) =>
  group.custom ? (
    <CustomMenu
      label={
        <>
          <UserRound size={13} />
          <span className="max-w-28 truncate">{group.custom.manager_name || "No manager"}</span>
        </>
      }
      ariaLabel={`${group.name} manager`}
      placement="bottom-end"
      closeOnSelect
      disabled={busy}
    >
      <CustomMenu.MenuItem onClick={() => onChange({ manager_id: null })}>No manager</CustomMenu.MenuItem>
      {managers.map((manager) => (
        <CustomMenu.MenuItem key={manager.id} onClick={() => onChange({ manager_id: manager.id })}>
          {manager.name}
        </CustomMenu.MenuItem>
      ))}
    </CustomMenu>
  ) : (
    <GroupChip>
      <Repeat2 size={13} /> Auto
    </GroupChip>
  );

export const groupDate = (group: GroupView, full = false) =>
  group.custom
    ? new Date(group.custom.created_at).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        ...(full && { year: "numeric" }),
      })
    : "From roster";

type Props = {
  workspaceSlug: string;
  projectId: string;
  href: string;
  groupHref: (group: GroupView) => string;
  groups: GroupView[];
  managers: Managers;
  view: ReturnType<typeof useGroupOverview>;
  onCreate: () => void;
  onEdit: (group: GroupView, details: Partial<IRosterGroupDetails>) => void;
  quickActions: (group: GroupView) => ReactNode;
  busy: boolean;
};

export const GroupOverview = ({
  workspaceSlug,
  projectId,
  href,
  groupHref,
  groups,
  managers,
  view,
  onCreate,
  onEdit,
  quickActions,
  busy,
}: Props) => {
  const {
    layout,
    setLayout,
    sort,
    setSort,
    showPositions,
    setShowPositions,
    searchOpen,
    setSearchOpen,
    search,
    setSearch,
    coaches,
    setCoaches,
    collapsed,
    setCollapsed,
  } = view;
  const query = search.trim().toLocaleLowerCase();
  const activeFilters = coaches.length;
  const clearFilters = () => setCoaches([]);
  const filtered = groups
    .filter(
      (group) =>
        (showPositions || group.custom) &&
        (!query ||
          group.name.toLocaleLowerCase().includes(query) ||
          group.custom?.manager_name?.toLocaleLowerCase().includes(query)) &&
        (!coaches.length || (group.custom?.manager_id && coaches.includes(group.custom.manager_id)))
    )
    .sort((a, b) => {
      if (sort === "size") return b.players.length - a.players.length || a.name.localeCompare(b.name);
      if (sort === "recent" && a.custom && b.custom) return b.custom.created_at.localeCompare(a.custom.created_at);
      return sort === "name" ? a.name.localeCompare(b.name) : 0;
    });
  const sections = [filtered.filter((group) => group.custom), filtered.filter((group) => !group.custom)];
  const chips = coaches.map((id) => ({
    key: id,
    text: managers.find((manager) => manager.id === id)?.name || "Former staff",
    remove: () => setCoaches((ids) => togglePlayers(ids, [id])),
  }));

  return (
    <>
      <GroupPageHeader workspaceSlug={workspaceSlug} projectId={projectId} href={href} count={groups.length}>
        {searchOpen ? (
          <GroupSearch value={search} onChange={setSearch} label="Search groups or coaches" autoFocus />
        ) : (
          <button
            type="button"
            className="grid size-7 shrink-0 place-items-center rounded text-custom-text-300 hover:bg-custom-background-90"
            aria-label="Search groups or coaches"
            onClick={() => setSearchOpen(true)}
          >
            <Search size={16} />
          </button>
        )}
        <div
          className="flex items-center rounded-md bg-custom-background-80 p-0.5"
          role="group"
          aria-label="Group layout"
        >
          {(["list", "gallery"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-label={key === "list" ? "List layout" : "Gallery layout"}
              aria-pressed={layout === key}
              onClick={() => setLayout(key)}
              className={cn(
                "grid h-6 w-8 place-items-center rounded text-custom-text-300",
                layout === key && "bg-custom-background-100 text-custom-text-100 shadow-sm"
              )}
            >
              {key === "list" ? <List size={15} /> : <LayoutGrid size={15} />}
            </button>
          ))}
        </div>
        <GroupPopover
          label={
            <>
              <ListFilter size={14} /> Filters{" "}
              {activeFilters > 0 && (
                <span className="rounded-full bg-custom-primary-100 px-1.5 text-white">{activeFilters}</span>
              )}
              <ChevronDown size={12} />
            </>
          }
        >
          <MenuHeading>Managed by</MenuHeading>
          {managers.map((manager) => (
            <FilterOption
              key={manager.id}
              label={manager.name}
              checked={coaches.includes(manager.id)}
              count={groups.filter((group) => group.custom?.manager_id === manager.id).length}
              onChange={() => setCoaches((ids) => togglePlayers(ids, [manager.id]))}
            />
          ))}
          {!managers.length && <p className="px-2 py-1.5 text-xs text-custom-text-400">No staff available.</p>}
        </GroupPopover>
        <GroupPopover
          label={
            <>
              Display <ChevronDown size={12} />
            </>
          }
        >
          <MenuHeading>Order by</MenuHeading>
          {Object.entries(SORT_LABELS).map(([value, label]) => (
            <label
              key={value}
              className="flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-custom-background-90"
            >
              <input
                type="radio"
                name="group-order"
                checked={sort === value}
                onChange={() => setSort(value as keyof typeof SORT_LABELS)}
              />
              {label}
            </label>
          ))}
          <div className="mt-1 border-t border-custom-border-200 pt-1">
            <FilterOption
              label="Show position groups"
              checked={showPositions}
              onChange={() => setShowPositions(!showPositions)}
            />
          </div>
        </GroupPopover>
        <Button size="sm" variant="primary" prependIcon={<Plus />} onClick={onCreate} disabled={busy}>
          Add group
        </Button>
      </GroupPageHeader>
      {activeFilters > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-custom-border-200 px-5 py-2">
          {chips.map((chip) => (
            <GroupChip key={chip.key}>
              {chip.text}
              <button type="button" aria-label={`Remove ${chip.text} filter`} onClick={chip.remove}>
                <X size={12} />
              </button>
            </GroupChip>
          ))}
          <Button size="sm" variant="neutral-primary" onClick={clearFilters}>
            Clear all
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        {SECTIONS.map((title, section) => {
          const items = sections[section];
          if (section === 1 && !items.length) return null;
          if (!filtered.length) return null;
          const isCollapsed = collapsed.includes(title);
          return (
            <section key={title} aria-label={title} className={cn(layout === "gallery" && "px-5 pt-5")}>
              <div
                className={cn(
                  "flex items-center justify-between gap-2",
                  layout === "list"
                    ? "sticky top-0 z-[2] h-10 border-b border-custom-border-200 bg-custom-background-90 px-5"
                    : "mb-3"
                )}
              >
                {layout === "list" ? (
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => setCollapsed((values) => togglePlayers(values, [title]))}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium"
                  >
                    <ChevronDown
                      size={14}
                      className={cn("shrink-0 text-custom-text-400", isCollapsed && "-rotate-90")}
                    />
                    {section === 0 ? (
                      <UsersRound size={15} className="text-custom-text-400" />
                    ) : (
                      <Repeat2 size={15} className="text-custom-text-400" />
                    )}
                    {title} <span className="text-xs tabular-nums text-custom-text-400">{items.length}</span>
                    {section === 1 && (
                      <span className="hidden text-xs font-normal text-custom-text-400 sm:inline">
                        Auto · from roster positions
                      </span>
                    )}
                  </button>
                ) : (
                  <h2 className="text-sm font-medium">
                    {title} <span className="ml-1 text-xs tabular-nums text-custom-text-400">{items.length}</span>
                  </h2>
                )}
                {section === 0 && layout === "list" && (
                  <button
                    type="button"
                    aria-label="Add custom group"
                    onClick={onCreate}
                    disabled={busy}
                    className="grid size-7 place-items-center rounded text-custom-text-300 hover:bg-custom-background-80"
                  >
                    <Plus size={16} />
                  </button>
                )}
              </div>
              {(layout === "gallery" || !isCollapsed) && (
                <div
                  className={cn(
                    layout === "gallery" &&
                      "grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,255px),1fr))]"
                  )}
                >
                  {items.map((group) => (
                    <article
                      key={group.id}
                      className={cn(
                        "relative min-w-0 hover:bg-custom-background-90",
                        layout === "gallery"
                          ? "flex flex-col gap-3 rounded-md border border-custom-border-200 bg-custom-background-100 p-3.5"
                          : "flex min-h-12 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-custom-border-200 px-5 py-2 sm:flex-nowrap"
                      )}
                    >
                      <Link
                        href={groupHref(group)}
                        className="absolute inset-0 rounded-sm"
                        aria-label={`Open ${group.name}`}
                      />
                      <div
                        className={cn(
                          "pointer-events-none flex min-w-0 flex-1 items-center gap-2.5",
                          layout === "gallery" && "pr-8"
                        )}
                      >
                        <GroupIcon color={group.color} size={layout === "gallery" ? 25 : 21} />
                        <h3 className="shrink-0 max-w-[65%] truncate text-sm font-medium">{group.name}</h3>
                        {layout === "list" && (
                          <p className="hidden truncate text-xs text-custom-text-400 md:block">{group.description}</p>
                        )}
                      </div>
                      {layout === "gallery" && (
                        <p className="pointer-events-none min-h-4 truncate text-xs text-custom-text-300">
                          {group.description}
                        </p>
                      )}
                      <div
                        className={cn(
                          "flex min-w-0 flex-wrap items-center gap-1.5",
                          layout === "list" ? "sm:flex-nowrap" : "justify-between"
                        )}
                      >
                        <GroupChip title={`${group.players.length} players`}>
                          <UsersRound size={13} />
                          {group.players.length}
                          {layout === "gallery" && " players"}
                        </GroupChip>
                        <div className="relative z-[1]">
                          <GroupManagerControl
                            group={group}
                            managers={managers}
                            busy={busy}
                            onChange={(details) => onEdit(group, details)}
                          />
                        </div>
                        <GroupChip>
                          <CalendarDays size={13} />
                          {groupDate(group)}
                        </GroupChip>
                        {layout === "list" && (
                          <div className="hidden xl:block">
                            <PlayerStack players={group.players} />
                          </div>
                        )}
                      </div>
                      <div
                        className={cn(
                          "z-[1] flex shrink-0 items-center",
                          layout === "gallery" ? "absolute right-2 top-2.5" : "relative ml-auto sm:ml-0"
                        )}
                      >
                        {quickActions(group)}
                      </div>
                    </article>
                  ))}
                  {!items.length && <p className="px-5 py-4 text-sm text-custom-text-300">No custom groups match.</p>}
                </div>
              )}
            </section>
          );
        })}
        {!filtered.length && (
          <div className="flex flex-col items-center gap-3 px-5 py-24 text-center">
            <GroupIcon color="#737373" size={44} />
            <h2 className="text-base font-semibold">{groups.length ? "No groups match" : "No roster groups yet"}</h2>
            <p className="text-sm text-custom-text-300">
              {groups.length
                ? "Try a different search or change the display and filters."
                : "Create a custom group to organize your roster."}
            </p>
            {groups.length ? (
              <Button
                size="sm"
                variant="neutral-primary"
                onClick={() => {
                  clearFilters();
                  setSearch("");
                  setShowPositions(true);
                }}
              >
                Reset view
              </Button>
            ) : (
              <Button size="sm" variant="primary" prependIcon={<Plus />} onClick={onCreate}>
                Add group
              </Button>
            )}
          </div>
        )}
      </div>
    </>
  );
};

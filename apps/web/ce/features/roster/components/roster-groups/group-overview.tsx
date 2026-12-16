import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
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
import { Breadcrumbs, Button, Header, Loader, cn } from "@plane/ui";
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

const SORT_LABELS = { recent: "Created date", name: "Name", size: "Players" };
const SECTIONS = ["Custom groups", "Position groups"] as const;
const GROUP_GRID = "grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-4";

export const useGroupOverview = () => {
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [sort, setSort] = useState<keyof typeof SORT_LABELS>("recent");
  const [showPositions, setShowPositions] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creators, setCreators] = useState<string[]>([]);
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
    creators,
    setCreators,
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
          {active && (
            <Link
              href={href}
              aria-label="Back to groups"
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-custom-border-200 px-2 text-xs font-medium text-custom-text-200 hover:bg-custom-background-90 hover:text-custom-text-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Back
            </Link>
          )}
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

export const groupDate = (createdAt: string, full = false) =>
  new Date(createdAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(full && { year: "numeric" }),
  });

export const GroupOverviewLoader = () => (
  <Loader className="min-h-0 flex-1 overflow-hidden px-4 pb-6 pt-6 motion-reduce:animate-none sm:px-6">
    <span className="sr-only">Loading groups…</span>
    <div aria-hidden="true">
      <Loader.Item width="112px" height="16px" className="mb-3" />
      <div className={GROUP_GRID}>
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="min-w-0 rounded-xl border border-custom-border-200 bg-custom-background-90/50 p-3"
          >
            <div className="flex items-center gap-2.5">
              <Loader.Item width="32px" height="32px" className="shrink-0" />
              <Loader.Item width="44%" height="16px" />
            </div>
            <Loader.Item width="72%" height="12px" className="mt-2" />
            <div className="mt-3 flex h-6 items-center justify-between gap-2">
              <Loader.Item width="64px" height="12px" />
              <Loader.Item width="48px" height="20px" />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-custom-border-200 pt-2">
              <Loader.Item width="76px" height="16px" />
              <Loader.Item width="36px" height="12px" />
            </div>
          </div>
        ))}
      </div>
    </div>
  </Loader>
);

type Props = {
  workspaceSlug: string;
  projectId: string;
  href: string;
  groupHref: (group: GroupView) => string;
  groups: GroupView[];
  view: ReturnType<typeof useGroupOverview>;
  onCreate: () => void;
  quickActions: (group: GroupView) => ReactNode;
  busy: boolean;
};

const GroupCard = ({
  group,
  groupHref,
  quickActions,
}: Pick<Props, "groupHref" | "quickActions"> & { group: GroupView }) => {
  const count = group.players.length;
  const description = group.description.trim();
  return (
    <article className="relative flex min-w-0 flex-col rounded-xl border border-custom-border-200 bg-custom-background-90/50 p-3 transition-colors hover:border-custom-border-300 hover:bg-custom-background-90">
      <Link
        href={groupHref(group)}
        aria-label={`Open ${group.name}`}
        className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100"
      />
      <div className="pointer-events-none flex items-center gap-2.5">
        <GroupIcon color={group.color} size={32} />
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-custom-text-100">{group.name}</h3>
        <div className="pointer-events-auto relative shrink-0">{quickActions(group)}</div>
      </div>
      {description && <p className="pointer-events-none mt-2 truncate text-xs text-custom-text-300">{description}</p>}
      <div className="mt-auto pt-3">
        <div className="flex min-h-6 items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-custom-text-200">
            <UsersRound size={14} aria-hidden="true" />
            {count} {count === 1 ? "player" : "players"}
          </span>
          <PlayerStack players={group.players} limit={3} />
        </div>
        {group.custom && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-custom-border-200 pt-2">
            <GroupChip title={`Created by ${group.custom.created_by_name || "Unknown"}`}>
              <UserRound size={13} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{group.custom.created_by_name || "Unknown"}</span>
            </GroupChip>
            <span className="flex items-center gap-1.5 text-xs text-custom-text-400">
              <CalendarDays size={13} aria-hidden="true" />
              {groupDate(group.custom.created_at)}
            </span>
          </div>
        )}
      </div>
    </article>
  );
};

export const GroupOverview = ({
  workspaceSlug,
  projectId,
  href,
  groupHref,
  groups,
  view,
  onCreate,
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
    creators,
    setCreators,
    collapsed,
    setCollapsed,
  } = view;
  const query = search.trim().toLocaleLowerCase();
  const activeFilters = creators.length;
  const clearFilters = () => setCreators([]);
  const creatorOptions = new Map<string, { name: string; count: number }>();
  for (const { custom } of groups) {
    if (!custom?.created_by) continue;
    const option = creatorOptions.get(custom.created_by);
    creatorOptions.set(custom.created_by, {
      name: custom.created_by_name || "Unknown",
      count: (option?.count ?? 0) + 1,
    });
  }
  const filtered = groups
    .filter(
      (group) =>
        (showPositions || group.custom) &&
        (!query ||
          group.name.toLocaleLowerCase().includes(query) ||
          group.custom?.created_by_name?.toLocaleLowerCase().includes(query)) &&
        (!creators.length || (group.custom?.created_by && creators.includes(group.custom.created_by)))
    )
    .sort((a, b) => {
      if (sort === "size") return b.players.length - a.players.length || a.name.localeCompare(b.name);
      if (sort === "recent" && a.custom && b.custom) return b.custom.created_at.localeCompare(a.custom.created_at);
      return sort === "name" ? a.name.localeCompare(b.name) : 0;
    });
  const sections = [filtered.filter((group) => group.custom), filtered.filter((group) => !group.custom)];
  const chips = creators.map((id) => ({
    key: id,
    text: creatorOptions.get(id)?.name || "Unknown",
    remove: () => setCreators((ids) => togglePlayers(ids, [id])),
  }));

  return (
    <>
      <GroupPageHeader workspaceSlug={workspaceSlug} projectId={projectId} href={href} count={groups.length}>
        {searchOpen ? (
          <GroupSearch value={search} onChange={setSearch} label="Search groups or creators" autoFocus />
        ) : (
          <button
            type="button"
            className="grid size-7 shrink-0 place-items-center rounded text-custom-text-300 hover:bg-custom-background-90"
            aria-label="Search groups or creators"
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
          {(["list", "grid"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-label={key === "list" ? "List layout" : "Grid layout"}
              title={key === "list" ? "List view" : "Grid view"}
              aria-pressed={layout === key}
              onClick={() => setLayout(key)}
              className={cn(
                "grid h-6 w-8 place-items-center rounded text-custom-text-300",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100",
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
          <MenuHeading>Created by</MenuHeading>
          {[...creatorOptions.entries()]
            .sort(([, a], [, b]) => a.name.localeCompare(b.name))
            .map(([id, { name, count }]) => (
              <FilterOption
                key={id}
                label={name}
                checked={creators.includes(id)}
                count={count}
                onChange={() => setCreators((ids) => togglePlayers(ids, [id]))}
              />
            ))}
          {!creatorOptions.size && (
            <p className="px-2 py-1.5 text-xs text-custom-text-400">No creators to filter by.</p>
          )}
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
          if (!filtered.length || (!items.length && (layout === "grid" || section === 1))) return null;
          const isCollapsed = collapsed.includes(title);
          return (
            <section key={title} aria-label={title} className={cn(layout === "grid" && "px-4 pt-6 sm:px-6")}>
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
                  </button>
                ) : (
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    {title}{" "}
                    <span className="text-xs font-normal tabular-nums text-custom-text-400">{items.length}</span>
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
              {layout === "grid" ? (
                <div className={GROUP_GRID}>
                  {items.map((group) => (
                    <GroupCard key={group.id} group={group} groupHref={groupHref} quickActions={quickActions} />
                  ))}
                </div>
              ) : !isCollapsed ? (
                <div>
                  {items.map((group) => (
                    <article
                      key={group.id}
                      className="relative flex min-h-12 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-custom-border-200 px-5 py-2 hover:bg-custom-background-90 sm:flex-nowrap"
                    >
                      <Link
                        href={groupHref(group)}
                        className="absolute inset-0 rounded-sm"
                        aria-label={`Open ${group.name}`}
                      />
                      <div className="pointer-events-none flex min-w-0 flex-1 items-center gap-2.5">
                        <GroupIcon color={group.color} size={21} />
                        <h3 className="shrink-0 max-w-[65%] truncate text-sm font-medium">{group.name}</h3>
                        <p className="hidden truncate text-xs text-custom-text-400 md:block">{group.description}</p>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:flex-nowrap">
                        <GroupChip title={`${group.players.length} players`}>
                          <UsersRound size={13} />
                          {group.players.length}
                        </GroupChip>
                        {group.custom && (
                          <>
                            <GroupChip title={`Created by ${group.custom.created_by_name || "Unknown"}`}>
                              <UserRound size={13} aria-hidden="true" className="shrink-0" />
                              <span className="truncate">{group.custom.created_by_name || "Unknown"}</span>
                            </GroupChip>
                            <GroupChip>
                              <CalendarDays size={13} />
                              {groupDate(group.custom.created_at)}
                            </GroupChip>
                          </>
                        )}
                        <div className="hidden xl:block">
                          <PlayerStack players={group.players} />
                        </div>
                      </div>
                      <div className="relative z-[1] ml-auto flex shrink-0 items-center sm:ml-0">
                        {quickActions(group)}
                      </div>
                    </article>
                  ))}
                  {!items.length && <p className="px-5 py-4 text-sm text-custom-text-300">No custom groups match.</p>}
                </div>
              ) : null}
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

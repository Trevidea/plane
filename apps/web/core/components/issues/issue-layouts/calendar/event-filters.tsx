"use client";

import type { ReactNode } from "react";
import { createContext, useContext, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { CalendarDays, ChevronDown, ListFilter, Search } from "lucide-react";
import { Calendar } from "@plane/propel/calendar";
import { cn, getDate, renderFormattedDate, renderFormattedPayloadDate } from "@plane/utils";
import { useUserProfile } from "@/hooks/store/user";
import { IssueService } from "@/services/issue/issue.service";
import { FiltersDropdown } from "../filters/header/helpers/dropdown";
import { FilterHeader } from "../filters/header/helpers/filter-header";
import { FilterOption } from "../filters/header/helpers/filter-option";

const issueService = new IssueService();
const sections = [
  { key: "types", label: "Event Type", allLabel: "All event types" },
  { key: "statuses", label: "Status", allLabel: "All statuses" },
  { key: "coaches", label: "Coach Assigned", allLabel: "All coaches" },
  { key: "opponents", label: "Opponent", allLabel: "All opponents" },
] as const;
const statuses = ["Scheduled", "Live", "Completed", "Cancelled"];

type OptionKey = (typeof sections)[number]["key"];
type TEventFilters = Record<OptionKey, string[]> & { date_from?: string; date_to?: string };
const EMPTY_EVENT_FILTERS: TEventFilters = { types: [], statuses: [], coaches: [], opponents: [] };

function filterCount(filters: TEventFilters) {
  const rangeCount = filters.date_from || filters.date_to ? 1 : 0;
  return sections.reduce((count, { key }) => count + filters[key].length, rangeCount);
}

type Props = {
  value: TEventFilters;
  onChange: (filters: TEventFilters) => void;
};

const EventFiltersContext = createContext<Props | null>(null);

export function EventFiltersProvider({ children }: { children: ReactNode }) {
  const [value, onChange] = useState<TEventFilters>(EMPTY_EVENT_FILTERS);
  const filters = useMemo(() => ({ value, onChange }), [value]);
  return <EventFiltersContext.Provider value={filters}>{children}</EventFiltersContext.Provider>;
}

export function useCalendarEventFilters() {
  const filters = useContext(EventFiltersContext)?.value;
  return filters && filterCount(filters) ? JSON.stringify(filters) : undefined;
}

export function EventFilters() {
  const props = useContext(EventFiltersContext);
  if (!props) return null;

  const count = filterCount(props.value);

  return (
    <FiltersDropdown
      placement="bottom-end"
      menuButton={
        <span
          className={cn(
            "flex h-7 w-24 items-center justify-center gap-1.5 whitespace-nowrap rounded border text-xs font-medium",
            count
              ? "border-custom-primary-100/30 bg-custom-primary-100/10 text-custom-primary-100"
              : "border-custom-border-200 text-custom-text-200 hover:bg-custom-background-90"
          )}
        >
          <ListFilter className="size-3.5" />
          Filter{count > 0 && ` (${count})`}
          <ChevronDown className="size-3.5 transition-transform [[aria-expanded=true]_&]:rotate-180" />
        </span>
      }
    >
      <EventFilterPanel {...props} />
    </FiltersDropdown>
  );
}

function FilterSection({ label, children }: { label: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(true);
  return (
    <div role="group" aria-label={label} className="py-2">
      <FilterHeader
        title={label}
        isPreviewEnabled={expanded}
        handleIsPreviewEnabled={() => setExpanded((open) => !open)}
      />
      {expanded && children}
    </div>
  );
}

function EventFilterPanel({ value, onChange }: Props) {
  const { workspaceSlug, projectId } = useParams<{ workspaceSlug: string; projectId: string }>();
  const [search, setSearch] = useState("");
  const { data, isLoading, error, mutate } = useSWR(
    ["calendar-filter-options", workspaceSlug, projectId],
    () => issueService.getCalendarFilterOptions(workspaceSlug, projectId),
    { revalidateOnFocus: false }
  );
  const coaches = new Map(data?.coaches?.map(({ id, name }) => [id, name]));
  const options = { types: data?.types ?? [], statuses, coaches: coaches.keys(), opponents: data?.opponents ?? [] };
  const query = search.trim().toLowerCase();

  const toggle = (key: OptionKey, option: string) => {
    const selected = value[key];
    onChange({
      ...value,
      [key]: selected.includes(option) ? selected.filter((item) => item !== option) : [...selected, option],
    });
  };

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-custom-border-200 px-3 py-2">
        <Search className="size-3.5 text-custom-text-300" />
        <input
          type="search"
          aria-label="Search event filters"
          placeholder="Search filters"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-xs text-custom-text-100 outline-none placeholder:text-custom-text-400"
        />
        <button
          type="button"
          disabled={!filterCount(value)}
          onClick={() => onChange(EMPTY_EVENT_FILTERS)}
          className="text-xs font-medium text-custom-primary-100 disabled:text-custom-text-400"
        >
          Clear all
        </button>
      </div>
      <div className="vertical-scrollbar scrollbar-sm relative max-h-[75vh] w-full divide-y divide-custom-border-200 overflow-y-auto px-2.5">
        {!query && (
          <FilterSection label="Date Range">
            <EventDateRange value={value} onChange={onChange} />
          </FilterSection>
        )}
        {error && (
          <button type="button" className="p-3 text-xs text-custom-primary-100" onClick={() => void mutate()}>
            Couldn’t load event options. Retry
          </button>
        )}
        {sections.map(({ key, label, allLabel }) => {
          const selected = value[key];
          const items = Array.from(new Set([...options[key], ...selected]))
            .map((id) => ({ id, name: key === "coaches" ? (coaches.get(id) ?? "Unavailable coach") : id }))
            .filter(({ name }) => name.toLowerCase().includes(query));
          return (
            <FilterSection key={key} label={label}>
              {!query && (
                <FilterOption
                  title={allLabel}
                  multiple={false}
                  isChecked={!selected.length}
                  onClick={() => onChange({ ...value, [key]: [] })}
                />
              )}
              {items.map(({ id, name }) => (
                <FilterOption
                  key={id}
                  title={name}
                  multiple={false}
                  isChecked={selected.includes(id)}
                  onClick={() => toggle(key, id)}
                />
              ))}
              {!items.length && (
                <p className="px-1.5 py-1 text-xs text-custom-text-400">
                  {isLoading && key !== "statuses" ? "Loading…" : query ? "No matches" : "No options available"}
                </p>
              )}
            </FilterSection>
          );
        })}
      </div>
    </>
  );
}

function EventDateRange({ value, onChange }: Props) {
  const { data: profile } = useUserProfile();
  const [active, setActive] = useState<"date_from" | "date_to">();
  const from = getDate(value.date_from);
  const to = getDate(value.date_to);
  const selectingStart = active === "date_from";

  return (
    <div
      className="text-xs text-custom-text-200"
      onKeyDown={(event) => {
        if (active && event.key === "Escape") {
          event.stopPropagation();
          setActive(undefined);
        }
      }}
    >
      <FilterOption
        title="All dates"
        multiple={false}
        isChecked={!from && !to}
        onClick={() => {
          setActive(undefined);
          onChange({ ...value, date_from: undefined, date_to: undefined });
        }}
      />
      <div className="mt-1 flex items-center gap-1.5">
        {(["date_from", "date_to"] as const).map((key) => {
          const label = key === "date_from" ? "From" : "To";
          const date = renderFormattedDate(value[key]);
          return (
            <button
              key={key}
              type="button"
              aria-label={date ? `${label} ${date}` : label}
              aria-expanded={active === key}
              onClick={() => setActive(active === key ? undefined : key)}
              className={cn(
                "flex h-7 min-w-0 flex-1 items-center justify-center gap-1.5 rounded border px-1.5 hover:bg-custom-background-90",
                active === key ? "border-custom-primary-100 text-custom-primary-100" : "border-custom-border-200"
              )}
            >
              <CalendarDays className="size-3.5 shrink-0" />
              <span className="truncate">{date ?? label}</span>
            </button>
          );
        })}
      </div>
      {active && (
        <Calendar
          key={active}
          className="mx-auto mt-2 w-fit isolate rounded-md border border-custom-border-200 p-2 ![--rdp-cell-size:34px] ![--rdp-caption-font-size:0.875rem]"
          classNames={{ nav: "absolute right-2 top-2 flex" }}
          captionLayout="dropdown"
          mode="range"
          fixedWeeks
          autoFocus
          weekStartsOn={profile?.start_of_the_week}
          defaultMonth={getDate(value[active]) ?? from ?? to}
          selected={{ from: from ?? to, to: to ?? from }}
          disabled={selectingStart ? to && { after: to } : from && { before: from }}
          onSelect={(_, day) => {
            onChange({ ...value, [active]: renderFormattedPayloadDate(day) });
            setActive(selectingStart && !to ? "date_to" : undefined);
          }}
        />
      )}
    </div>
  );
}

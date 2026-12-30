"use client";

import type { ReactNode } from "react";
import { createContext, useContext, useMemo, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { ChevronDown, ListFilter, Search } from "lucide-react";
import { cn, getDate, renderFormattedPayloadDate } from "@plane/utils";
import { DateRangeDropdown } from "@/components/dropdowns/date-range";
import { useInstance } from "@/hooks/store/use-instance";
import { IssueService } from "@/services/issue/issue.service";
import { FiltersDropdown } from "../filters/header/helpers/dropdown";
import { FilterHeader } from "../filters/header/helpers/filter-header";
import { FilterOption } from "../filters/header/helpers/filter-option";
import { ACTIVITY_TYPES } from "./activity-types";

const issueService = new IssueService();
const sections = [
  { key: "activity_types", label: "Activity Type", allLabel: "All activities" },
  { key: "types", label: "Event Type", allLabel: "All event types" },
  { key: "statuses", label: "Status", allLabel: "All statuses" },
  { key: "coaches", label: "Coach Assigned", allLabel: "All coaches" },
  { key: "opponents", label: "Opponent", allLabel: "All opponents" },
] as const;
const activityLabels = new Map(Object.entries(ACTIVITY_TYPES).map(([id, item]) => [id, item.plural]));
const statuses = ["Scheduled", "Live", "Completed", "Cancelled"];

type OptionKey = (typeof sections)[number]["key"];
type TEventFilters = Record<OptionKey, string[]> & { date_from?: string; date_to?: string };
const EMPTY_EVENT_FILTERS: TEventFilters = { activity_types: [], types: [], statuses: [], coaches: [], opponents: [] };

function filterCount(filters: TEventFilters) {
  const rangeCount = filters.date_from || filters.date_to ? 1 : 0;
  return sections.reduce((count, { key }) => count + filters[key].length, rangeCount);
}

type Props = {
  tasksEnabled: boolean;
  value: TEventFilters;
  onChange: (filters: TEventFilters) => void;
};

const EventFiltersContext = createContext<Props | null>(null);

export const EventFiltersProvider = observer(function EventFiltersProvider({ children }: { children: ReactNode }) {
  const tasksEnabled = useInstance().config?.tasks_enabled === true;
  const [value, onChange] = useState<TEventFilters>(EMPTY_EVENT_FILTERS);
  const filters = useMemo(() => ({ value, onChange, tasksEnabled }), [value, tasksEnabled]);
  return <EventFiltersContext.Provider value={filters}>{children}</EventFiltersContext.Provider>;
});

export function useTasksEnabled() {
  return useContext(EventFiltersContext)?.tasksEnabled ?? false;
}

export function useIsTeamActivity() {
  return useContext(EventFiltersContext) !== null;
}

export function useCalendarEventFilters() {
  const filters = useContext(EventFiltersContext)?.value;
  return filters && filterCount(filters) ? JSON.stringify(filters) : undefined;
}

export function EventFilters() {
  const props = useContext(EventFiltersContext);
  if (!props) return null;

  const { value, onChange } = props;
  const count = filterCount(value);

  return (
    <>
      <DateRangeDropdown
        value={{ from: getDate(value.date_from), to: getDate(value.date_to) }}
        onSelect={(range) =>
          onChange({
            ...value,
            date_from: renderFormattedPayloadDate(range?.from),
            date_to: renderFormattedPayloadDate(range?.to),
          })
        }
        mergeDates
        placeholder={{ from: "From", to: "To" }}
        hideIcon={{ from: false, to: true }}
        usePointerOutsideClick
        buttonVariant="transparent-with-text"
        buttonClassName="h-7 rounded border border-custom-border-200 px-2 text-xs max-sm:[&_span]:sr-only max-sm:[&_.lucide-arrow-right]:hidden"
        buttonContainerClassName="sm:w-[180px]"
        clearIconClassName="h-3.5 w-3.5"
        isClearable
      />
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
    </>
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

function EventFilterPanel({ value, onChange, tasksEnabled }: Props) {
  const { workspaceSlug, projectId } = useParams<{ workspaceSlug: string; projectId: string }>();
  const [search, setSearch] = useState("");
  const { data, isLoading, error, mutate } = useSWR(
    ["calendar-filter-options", workspaceSlug, projectId],
    () => issueService.getCalendarFilterOptions(workspaceSlug, projectId),
    { revalidateOnFocus: false }
  );
  const coaches = new Map(data?.coaches?.map(({ id, name }) => [id, name]));
  const options = {
    activity_types: activityLabels.keys(),
    types: data?.types ?? [],
    statuses,
    coaches: coaches.keys(),
    opponents: data?.opponents ?? [],
  };
  const query = search.trim().toLowerCase();

  const toggle = (key: OptionKey, option: string) => {
    if (key === "activity_types") {
      onChange({ ...value, activity_types: [option] });
      return;
    }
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
        {error && (
          <button type="button" className="p-3 text-xs text-custom-primary-100" onClick={() => void mutate()}>
            Couldn’t load event options. Retry
          </button>
        )}
        {sections.map(({ key, label, allLabel }) => {
          if (key === "activity_types" && !tasksEnabled) return null;
          const selected = value[key];
          const labels = key === "activity_types" ? activityLabels : key === "coaches" ? coaches : undefined;
          const items = Array.from(new Set([...options[key], ...selected]))
            .map((id) => ({ id, name: labels?.get(id) ?? (key === "coaches" ? "Unavailable coach" : id) }))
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

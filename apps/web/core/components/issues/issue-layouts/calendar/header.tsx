import { addDays, addMonths, startOfMonth } from "date-fns";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";

// components
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { TSupportedFilterTypeForUpdate } from "@plane/constants";
import { EIssueFilterType } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import type { TCalendarLayouts, TSupportedFilterForUpdate } from "@plane/types";
import { Button, Row } from "@plane/ui";
import { cn } from "@plane/utils";
import { dateViewControls } from "@/components/ui/date-view-controls";
import { CALENDAR_LAYOUTS } from "@/constants/calendar";
import { useCalendarView } from "@/hooks/store/use-calendar-view";
import type { IProjectEpicsFilter } from "@/plane-web/store/issue/epic";
import type { ICycleIssuesFilter } from "@/store/issue/cycle";
import type { IModuleIssuesFilter } from "@/store/issue/module";
import type { IProjectIssuesFilter } from "@/store/issue/project";
import type { IProjectViewIssuesFilter } from "@/store/issue/project-views";
import { ActivityLegend } from "./activity-legend";
import { CalendarMonthsDropdown } from "./dropdowns";
import { useIsTeamActivity } from "./event-filters";

interface ICalendarHeader {
  issuesFilterStore:
    | IProjectIssuesFilter
    | IModuleIssuesFilter
    | ICycleIssuesFilter
    | IProjectViewIssuesFilter
    | IProjectEpicsFilter;
  updateFilters?: (
    projectId: string,
    filterType: TSupportedFilterTypeForUpdate,
    filters: TSupportedFilterForUpdate
  ) => Promise<void>;
}

export const CalendarHeader: React.FC<ICalendarHeader> = observer((props) => {
  const { issuesFilterStore, updateFilters } = props;

  const { t } = useTranslation();
  const isTeamActivity = useIsTeamActivity();
  const { projectId } = useParams();
  const { selectedDate, setSelectedDate } = useCalendarView();

  const calendar = issuesFilterStore.issueFilters?.displayFilters?.calendar;
  const calendarLayout = calendar?.layout ?? "month";

  const handleLayoutChange = (layout: TCalendarLayouts) => {
    if (!updateFilters || layout === calendarLayout) return;

    updateFilters(projectId?.toString(), EIssueFilterType.DISPLAY_FILTERS, {
      calendar: { ...calendar, layout },
    });
  };

  const navigate = (direction: -1 | 1) => {
    const next =
      calendarLayout === "month"
        ? addMonths(startOfMonth(selectedDate), direction)
        : addDays(selectedDate, direction * (calendarLayout === "week" ? 7 : 1));
    setSelectedDate(next);
  };

  return (
    <Row className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <Button
          unstyled
          type="button"
          className="grid place-items-center"
          aria-label={`Previous ${calendarLayout}`}
          onClick={() => navigate(-1)}
        >
          <ChevronLeft size={16} strokeWidth={2} />
        </Button>
        <Button
          unstyled
          type="button"
          className="grid place-items-center"
          aria-label={`Next ${calendarLayout}`}
          onClick={() => navigate(1)}
        >
          <ChevronRight size={16} strokeWidth={2} />
        </Button>
        <CalendarMonthsDropdown issuesFilterStore={issuesFilterStore} />
      </div>
      {isTeamActivity && <ActivityLegend className="order-last w-full md:order-none md:ml-4 md:w-auto" />}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Button
          unstyled
          type="button"
          className={
            isTeamActivity
              ? dateViewControls.today
              : "h-6 rounded bg-custom-background-80 px-2.5 text-xs font-medium text-custom-text-200 hover:text-custom-text-100"
          }
          onClick={() => setSelectedDate(new Date())}
        >
          {t("common.today")}
        </Button>
        <div
          role="group"
          aria-label="Calendar view"
          className={
            isTeamActivity
              ? dateViewControls.group
              : "grid h-6 grid-cols-3 overflow-hidden rounded border border-custom-border-200 bg-custom-background-100"
          }
        >
          {Object.values(CALENDAR_LAYOUTS).map(({ key, title }) => (
            <button
              key={key}
              type="button"
              aria-pressed={calendarLayout === key}
              disabled={!updateFilters}
              onClick={() => handleLayoutChange(key)}
              className={cn(
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-custom-primary-100",
                isTeamActivity
                  ? dateViewControls.option
                  : "px-2.5 text-xs font-medium text-custom-text-200 transition-colors hover:bg-custom-background-90 hover:text-custom-text-100 aria-pressed:bg-custom-background-80 aria-pressed:text-custom-text-100"
              )}
            >
              {title}
            </button>
          ))}
        </div>
      </div>
    </Row>
  );
});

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
import { CALENDAR_LAYOUTS } from "@/constants/calendar";
import { useCalendarView } from "@/hooks/store/use-calendar-view";
import type { IProjectEpicsFilter } from "@/plane-web/store/issue/epic";
import type { ICycleIssuesFilter } from "@/store/issue/cycle";
import type { IModuleIssuesFilter } from "@/store/issue/module";
import type { IProjectIssuesFilter } from "@/store/issue/project";
import type { IProjectViewIssuesFilter } from "@/store/issue/project-views";
import { ACTIVITY_TYPES } from "./activity-types";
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
  setSelectedDate: (date: Date) => void;
}

export const CalendarHeader: React.FC<ICalendarHeader> = observer((props) => {
  const { issuesFilterStore, updateFilters, setSelectedDate } = props;

  const { t } = useTranslation();
  const isTeamActivity = useIsTeamActivity();
  const { projectId } = useParams();
  const issueCalendarView = useCalendarView();

  const calendar = issuesFilterStore.issueFilters?.displayFilters?.calendar;
  const calendarLayout = calendar?.layout ?? "month";
  const { activeMonthDate, activeWeekDate } = issueCalendarView.calendarFilters;

  const handleLayoutChange = (layout: TCalendarLayouts) => {
    if (!updateFilters || layout === calendarLayout) return;

    updateFilters(projectId?.toString(), EIssueFilterType.DISPLAY_FILTERS, {
      calendar: { ...calendar, layout },
    });
    issueCalendarView.updateCalendarPayload(layout === "month" ? activeMonthDate : activeWeekDate);
  };

  const handlePrevious = () => {
    if (calendarLayout === "month") {
      const previousMonthYear =
        activeMonthDate.getMonth() === 0 ? activeMonthDate.getFullYear() - 1 : activeMonthDate.getFullYear();
      const previousMonthMonth = activeMonthDate.getMonth() === 0 ? 11 : activeMonthDate.getMonth() - 1;

      const previousMonthFirstDate = new Date(previousMonthYear, previousMonthMonth, 1);

      issueCalendarView.updateCalendarFilters({
        activeMonthDate: previousMonthFirstDate,
      });
    } else {
      const previousWeekDate = new Date(
        activeWeekDate.getFullYear(),
        activeWeekDate.getMonth(),
        activeWeekDate.getDate() - 7
      );

      issueCalendarView.updateCalendarFilters({
        activeWeekDate: previousWeekDate,
      });
    }
  };

  const handleNext = () => {
    if (calendarLayout === "month") {
      const nextMonthYear =
        activeMonthDate.getMonth() === 11 ? activeMonthDate.getFullYear() + 1 : activeMonthDate.getFullYear();
      const nextMonthMonth = (activeMonthDate.getMonth() + 1) % 12;

      const nextMonthFirstDate = new Date(nextMonthYear, nextMonthMonth, 1);

      issueCalendarView.updateCalendarFilters({
        activeMonthDate: nextMonthFirstDate,
      });
    } else {
      const nextWeekDate = new Date(
        activeWeekDate.getFullYear(),
        activeWeekDate.getMonth(),
        activeWeekDate.getDate() + 7
      );

      issueCalendarView.updateCalendarFilters({
        activeWeekDate: nextWeekDate,
      });
    }
  };

  const handleToday = () => {
    const today = new Date();
    const firstDayOfCurrentMonth = new Date(today.getFullYear(), today.getMonth(), 1);

    issueCalendarView.updateCalendarFilters({
      activeMonthDate: firstDayOfCurrentMonth,
      activeWeekDate: today,
    });
    setSelectedDate(today);
  };

  return (
    <Row className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <Button unstyled type="button" className="grid place-items-center" onClick={handlePrevious}>
          <ChevronLeft size={16} strokeWidth={2} />
        </Button>
        <Button unstyled type="button" className="grid place-items-center" onClick={handleNext}>
          <ChevronRight size={16} strokeWidth={2} />
        </Button>
        <CalendarMonthsDropdown issuesFilterStore={issuesFilterStore} />
      </div>
      {isTeamActivity && (
        <div className="order-last flex w-full items-center gap-4 text-xs text-custom-text-200 md:order-none md:ml-4 md:w-auto">
          {Object.values(ACTIVITY_TYPES).map(({ label, icon: Icon, color }) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              <Icon className={cn("size-3.5", color)} aria-hidden="true" />
              {label}
            </span>
          ))}
        </div>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Button
          unstyled
          type="button"
          className="h-6 rounded bg-custom-background-80 px-2.5 text-xs font-medium text-custom-text-200 hover:text-custom-text-100"
          onClick={handleToday}
        >
          {t("common.today")}
        </Button>
        <div
          role="group"
          aria-label="Calendar view"
          className="grid grid-cols-2 self-stretch overflow-hidden rounded border border-custom-border-200 bg-custom-background-100"
        >
          {Object.values(CALENDAR_LAYOUTS).map(({ key, title }) => (
            <button
              key={key}
              type="button"
              aria-pressed={calendarLayout === key}
              disabled={!updateFilters}
              onClick={() => handleLayoutChange(key)}
              className={cn(
                "px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-custom-primary-100",
                calendarLayout === key
                  ? "bg-custom-background-80 text-custom-text-100"
                  : "text-custom-text-200 hover:bg-custom-background-90 hover:text-custom-text-100"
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

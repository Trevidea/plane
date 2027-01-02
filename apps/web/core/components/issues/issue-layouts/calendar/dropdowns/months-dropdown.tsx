import React, { useState } from "react";
import { observer } from "mobx-react";
import { usePopper } from "react-popper";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Popover, Transition } from "@headlessui/react";
import { Button as UnstyledButton } from "@plane/ui";
//hooks
// icons
// constants
import { MONTHS_LIST } from "@/constants/calendar";
import { useCalendarView } from "@/hooks/store/use-calendar-view";
import type { IProjectEpicsFilter } from "@/plane-web/store/issue/epic";
import type { ICycleIssuesFilter } from "@/store/issue/cycle";
import type { IModuleIssuesFilter } from "@/store/issue/module";
import type { IProjectIssuesFilter } from "@/store/issue/project";
import type { IProjectViewIssuesFilter } from "@/store/issue/project-views";
// helpers

const weekFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

interface Props {
  issuesFilterStore:
    | IProjectIssuesFilter
    | IModuleIssuesFilter
    | ICycleIssuesFilter
    | IProjectViewIssuesFilter
    | IProjectEpicsFilter;
}
export const CalendarMonthsDropdown: React.FC<Props> = observer((props: Props) => {
  const { issuesFilterStore } = props;

  const issueCalendarView = useCalendarView();

  const calendarLayout = issuesFilterStore.issueFilters?.displayFilters?.calendar?.layout ?? "month";

  const [referenceElement, setReferenceElement] = useState<HTMLButtonElement | null>(null);
  const [popperElement, setPopperElement] = useState<HTMLDivElement | null>(null);

  const { styles, attributes } = usePopper(referenceElement, popperElement, {
    placement: "auto",
    modifiers: [
      {
        name: "preventOverflow",
        options: {
          padding: 12,
        },
      },
    ],
  });

  const { selectedDate, setSelectedDate } = issueCalendarView;
  const week = calendarLayout === "week" ? issueCalendarView.allDaysOfActiveWeek : undefined;
  const days = week && Object.values(week);
  const title = days
    ? weekFormatter.formatRange(days[0].date, days[days.length - 1].date)
    : `${MONTHS_LIST[selectedDate.getMonth() + 1].title} ${selectedDate.getFullYear()}`;

  return (
    <Popover className="relative">
      <Popover.Button as={React.Fragment}>
        <UnstyledButton
          unstyled
          type="button"
          ref={setReferenceElement}
          className="text-xl font-semibold outline-none"
          disabled={calendarLayout === "day"}
        >
          {title}
        </UnstyledButton>
      </Popover.Button>
      <Transition
        as={React.Fragment}
        enter="transition ease-out duration-200"
        enterFrom="opacity-0 translate-y-1"
        enterTo="opacity-100 translate-y-0"
        leave="transition ease-in duration-150"
        leaveFrom="opacity-100 translate-y-0"
        leaveTo="opacity-0 translate-y-1"
      >
        <Popover.Panel className="fixed z-50">
          <div
            ref={setPopperElement}
            style={styles.popper}
            {...attributes.popper}
            className="w-56 divide-y divide-custom-border-200 rounded border border-custom-border-200 bg-custom-background-100 p-3 shadow-custom-shadow-rg"
          >
            <div className="flex items-center justify-between gap-2 pb-3">
              <UnstyledButton
                unstyled
                type="button"
                className="grid place-items-center"
                onClick={() => {
                  const previousYear = new Date(selectedDate.getFullYear() - 1, selectedDate.getMonth(), 1);
                  setSelectedDate(previousYear);
                }}
              >
                <ChevronLeft size={14} />
              </UnstyledButton>
              <span className="text-xs">{selectedDate.getFullYear()}</span>
              <UnstyledButton
                unstyled
                type="button"
                className="grid place-items-center"
                onClick={() => {
                  const nextYear = new Date(selectedDate.getFullYear() + 1, selectedDate.getMonth(), 1);
                  setSelectedDate(nextYear);
                }}
              >
                <ChevronRight size={14} />
              </UnstyledButton>
            </div>
            <div className="grid grid-cols-4 items-stretch justify-items-stretch gap-4 pt-3">
              {Object.values(MONTHS_LIST).map((month, index) => (
                <UnstyledButton
                  unstyled
                  key={month.shortTitle}
                  type="button"
                  className="rounded py-0.5 text-xs hover:bg-custom-background-80"
                  onClick={() => {
                    const newDate = new Date(selectedDate.getFullYear(), index, 1);
                    setSelectedDate(newDate);
                  }}
                >
                  {month.shortTitle}
                </UnstyledButton>
              ))}
            </div>
          </div>
        </Popover.Panel>
      </Transition>
    </Popover>
  );
});

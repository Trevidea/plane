import { action, computed, makeObservable, observable } from "mobx";
import type { ICalendarWeek, TCalendarLayouts } from "@plane/types";
import { EStartOfTheWeek } from "@plane/types";
import { generateCalendarData, renderFormattedPayloadDate } from "@plane/utils";
import type { IIssueRootStore } from "./root.store";

export interface ICalendarStore {
  selectedDate: Date;
  setSelectedDate: (date: Date) => void;
  allWeeksOfActiveMonth: ICalendarWeek[];
  allDaysOfActiveWeek: ICalendarWeek | undefined;
  getStartAndEndDate: (layout: TCalendarLayouts) => { startDate: string; endDate: string } | undefined;
}

export class CalendarStore implements ICalendarStore {
  // All three views follow the same local date, including when a week spans two months.
  selectedDate = new Date();
  private rootStore: IIssueRootStore;

  constructor(rootStore: IIssueRootStore) {
    this.rootStore = rootStore;
    makeObservable(this, {
      selectedDate: observable.ref,
      setSelectedDate: action,
      allWeeksOfActiveMonth: computed,
      allDaysOfActiveWeek: computed,
    });
  }

  setSelectedDate = (date: Date) => {
    this.selectedDate = date;
  };

  get allWeeksOfActiveMonth() {
    const date = this.selectedDate;
    const startOfWeek = this.rootStore.rootStore.user.userProfile.data?.start_of_the_week ?? EStartOfTheWeek.SUNDAY;
    const calendar = generateCalendarData(null, date, startOfWeek);
    return Object.values(calendar[`y-${date.getFullYear()}`][`m-${date.getMonth()}`]);
  }

  get allDaysOfActiveWeek() {
    const key = renderFormattedPayloadDate(this.selectedDate);
    return key ? this.allWeeksOfActiveMonth.find((week) => week[key]) : undefined;
  }

  getStartAndEndDate = (layout: TCalendarLayouts) => {
    const weeks = layout === "week" ? [this.allDaysOfActiveWeek] : this.allWeeksOfActiveMonth;
    const firstWeek = weeks[0];
    const lastWeek = weeks.at(-1);
    if (!firstWeek || !lastWeek) return;
    return { startDate: Object.keys(firstWeek)[0], endDate: Object.keys(lastWeek)[6] };
  };
}

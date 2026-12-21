import { formatDistanceToNow, formatDistanceToNowStrict } from "date-fns";

export const age = (date: string | number) => formatDistanceToNow(date, { addSuffix: true });
export const shortAge = (date: string | number) =>
  formatDistanceToNowStrict(date)
    .replace(/ months?$/, "mo")
    .replace(/ (\w)\w*/, "$1");

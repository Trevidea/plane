import { positionName } from "@/plane-web/features/roster/utils/roster-group-positions";
import type { Overview, OverviewData, Period } from "../model";
import { percentage, periods, plural } from "../model";

type Options = {
  format: "csv" | "pdf";
  data: OverviewData;
  overview: Overview;
  period: Period;
  position: string | null;
  group: string;
};

export async function downloadOverviewReport({ format, data, overview, period, position, group }: Options) {
  const title = `${data.name} · Team Overview`;
  const subtitle = `${periods[period]} · ${group} · ${new Date().toLocaleDateString()}`;
  const rows = [
    ["Roster", "Players", String(overview.players.length)],
    ["Roster", "Linked accounts", String(overview.linked)],
    ["Roster", "Waiting for approval", String(overview.requests.length)],
    [periods[period], "Cards assigned", String(overview.assigned.length)],
    [periods[period], "Film reviewed", percentage(overview.film)],
    ...overview.stages.map((s) => ["Cards by stage", s.name, String(s.cards.length)]),
    ...overview.coaches.map(([, c]) => ["Active cards by coach", c.name, String(c.cards.length)]),
    ...overview.behind.map((b) => ["Behind on film", b.player.player_name, plural(b.clips, "clip")]),
    ...[...overview.groups]
      .filter(([key]) => position === null || position === key)
      .map(([key, list]) => ["Position", positionName(key), plural(list.length, "player")]),
  ];
  const blob =
    format === "pdf"
      ? await (await import("./report-pdf")).reportPDF(title, subtitle, rows)
      : new Blob(
          [
            "\uFEFF",
            [[title, subtitle, ""], ["Section", "Metric", "Value"], ...rows]
              .map((r) =>
                r.map((cell) => `"${cell.replace(/^(?=\s*[=+@-]|[\t\r])/, "'").replace(/"/g, '""')}"`).join(",")
              )
              .join("\r\n"),
          ],
          { type: "text/csv;charset=utf-8;" }
        );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `team-overview-${data.identifier}-${period}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

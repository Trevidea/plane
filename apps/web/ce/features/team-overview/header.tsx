import { useState } from "react";
import { Check, Clock3, Download, FileText, Link2, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { EProjectFeatureKey } from "@plane/constants";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Breadcrumbs, CustomMenu, Header } from "@plane/ui";
import { AppHeader } from "@/components/core/app-header";
import { CommonProjectBreadcrumbs } from "@/plane-web/components/breadcrumbs/common";
import { TEAM_OVERVIEW } from "@/plane-web/components/projects/navigation/team-overview";
import { groupPositions, positionName } from "../roster/utils/roster-group-positions";
import type { Overview, OverviewData, Period } from "./model";
import { percentage, periods, plural, positionOf } from "./model";

type Options = {
  workspaceSlug: string;
  projectId: string;
  period: Period;
  position: string | null;
  data?: OverviewData;
  overview?: Overview;
  change: (key: "period" | "position", value: string | null) => void;
};

function MenuLabel({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Icon size={14} className={Icon === Download ? "shrink-0" : "hidden shrink-0 @md:block"} />
      <span className={Icon === Download ? "hidden @md:inline" : "max-w-32 truncate @md:max-w-40"}>{text}</span>
    </span>
  );
}

const buttonClass =
  "h-[30px] rounded-md border border-custom-border-300 bg-custom-background-90 !px-1.5 @md:!px-2.5 !text-[12.5px] font-normal text-custom-text-100 hover:bg-custom-background-80";

export function OverviewHeader({ workspaceSlug, projectId, data, overview, period, position, change }: Options) {
  const [exporting, setExporting] = useState(false);
  const positions = groupPositions(new Set(data?.players.map(positionOf)));
  const group = position === null ? "All position groups" : positionName(position);
  const download = async (format: "csv" | "pdf" | "link") => {
    if (!data || !overview) return;
    setExporting(true);
    try {
      if (format === "link") {
        await navigator.clipboard.writeText(window.location.href);
        setToast({ type: TOAST_TYPE.SUCCESS, title: "Link copied" });
        return;
      }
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
          ? await (await import("./report")).reportPDF(title, subtitle, rows)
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
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: format === "link" ? "Could not copy the link" : "Export failed" });
    } finally {
      setExporting(false);
    }
  };

  return (
    <AppHeader
      autoHeight
      header={
        <Header className="roster-surface min-w-0 flex-wrap !gap-y-2">
          <Header.LeftItem className="min-w-0 max-w-full">
            <Breadcrumbs className="min-w-0">
              <CommonProjectBreadcrumbs
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                featureKey={TEAM_OVERVIEW as EProjectFeatureKey}
                isLast
              />
            </Breadcrumbs>
          </Header.LeftItem>
          <Header.RightItem className="max-w-full flex-wrap !justify-start gap-2">
            <CustomMenu
              ariaLabel="Time range"
              label={<MenuLabel icon={Clock3} text={periods[period]} />}
              buttonClassName={buttonClass}
              placement="bottom-end"
              optionsClassName="min-w-48"
              closeOnSelect
            >
              {Object.entries(periods).map(([key, label]) => (
                <CustomMenu.MenuItem
                  key={key}
                  onClick={() => change("period", key)}
                  className="flex items-center justify-between gap-3"
                >
                  {label}
                  {period === key && <Check size={14} className="text-custom-primary-100" />}
                </CustomMenu.MenuItem>
              ))}
            </CustomMenu>
            <CustomMenu
              ariaLabel="Position group"
              label={<MenuLabel icon={Users} text={group} />}
              buttonClassName={
                buttonClass + (position === null ? "" : " !border-custom-primary-100 !text-custom-primary-100")
              }
              placement="bottom-end"
              optionsClassName="min-w-56 max-h-80 overflow-y-auto"
              closeOnSelect
            >
              {[null, ...positions].map((key) => (
                <CustomMenu.MenuItem
                  key={key ?? "all"}
                  onClick={() => change("position", key)}
                  className="flex items-center justify-between gap-3"
                >
                  {key === null ? "All position groups" : positionName(key)}
                  {key === position ? (
                    <Check size={14} className="text-custom-primary-100" />
                  ) : (
                    key && positionName(key) !== key && <span className="text-custom-text-300">{key}</span>
                  )}
                </CustomMenu.MenuItem>
              ))}
            </CustomMenu>
            <CustomMenu
              ariaLabel="Export Team Overview"
              noChevron
              label={<MenuLabel icon={Download} text={exporting ? "Exporting…" : "Export"} />}
              disabled={!overview || exporting}
              buttonClassName={buttonClass}
              placement="bottom-end"
              optionsClassName="min-w-52"
              closeOnSelect
            >
              <CustomMenu.MenuItem className="flex items-center gap-2" onClick={() => void download("csv")}>
                <FileText size={14} />
                Download CSV
              </CustomMenu.MenuItem>
              <CustomMenu.MenuItem className="flex items-center gap-2" onClick={() => void download("pdf")}>
                <FileText size={14} />
                Download PDF report
              </CustomMenu.MenuItem>
              <CustomMenu.MenuItem className="flex items-center gap-2" onClick={() => void download("link")}>
                <Link2 size={14} />
                Copy link to this view
              </CustomMenu.MenuItem>
            </CustomMenu>
          </Header.RightItem>
        </Header>
      }
    />
  );
}

import { observer } from "mobx-react";
import { Expand, Maximize2, Minimize2, Shrink } from "lucide-react";
// plane
import { useTranslation } from "@plane/i18n";
import type { TGanttViews } from "@plane/types";
import { Button, Row } from "@plane/ui";
import { cn } from "@plane/utils";
// components
import { VIEWS_LIST } from "@/components/gantt-chart/data";
import { dateViewControls } from "@/components/ui/date-view-controls";
// hooks
import { useTimeLineChartStore } from "@/hooks/use-timeline-chart";
import { GANTT_BREADCRUMBS_HEIGHT } from "../constants";

type Props = {
  children?: React.ReactNode;
  blockIds: string[];
  fullScreenMode: boolean;
  handleChartView: (view: TGanttViews) => void;
  handleToday: () => void;
  loaderTitle: string;
  segmentedControls?: boolean;
  toggleFullScreenMode: () => void;
  showToday: boolean;
};

export const GanttChartHeader: React.FC<Props> = observer((props) => {
  const { t } = useTranslation();
  const {
    blockIds,
    children,
    fullScreenMode,
    handleChartView,
    handleToday,
    loaderTitle,
    segmentedControls,
    toggleFullScreenMode,
    showToday,
  } = props;
  const { currentView } = useTimeLineChartStore();
  const [ExpandIcon, CollapseIcon] = segmentedControls ? [Maximize2, Minimize2] : [Expand, Shrink];
  const FullScreenIcon = fullScreenMode ? CollapseIcon : ExpandIcon;

  return (
    <Row
      className={cn(
        "relative flex w-full flex-shrink-0 flex-wrap items-center gap-2 whitespace-nowrap",
        segmentedControls ? "py-1.5" : "py-2"
      )}
      style={
        children || segmentedControls ? { minHeight: GANTT_BREADCRUMBS_HEIGHT } : { height: GANTT_BREADCRUMBS_HEIGHT }
      }
    >
      {children}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        <span className={segmentedControls ? "text-xs text-custom-text-200" : "text-sm font-medium"}>
          {blockIds ? `${blockIds.length} ${loaderTitle}` : t("common.loading")}
        </span>
        <div
          role="group"
          aria-label={t("common.timeline")}
          className={segmentedControls ? dateViewControls.group : "flex flex-wrap items-center gap-2"}
        >
          {VIEWS_LIST.map(({ key, i18n_title }) => (
            <Button
              key={key}
              unstyled
              type="button"
              aria-pressed={currentView === key}
              className={
                segmentedControls
                  ? dateViewControls.option
                  : "rounded-sm px-2 py-1 text-xs hover:bg-custom-background-90 aria-pressed:bg-custom-background-80"
              }
              onClick={() => handleChartView(key)}
            >
              {t(i18n_title)}
            </Button>
          ))}
        </div>

        {showToday && (
          <Button
            unstyled
            type="button"
            className={
              segmentedControls ? dateViewControls.today : "rounded-sm p-1 px-2 text-xs hover:bg-custom-background-80"
            }
            onClick={handleToday}
          >
            {t("common.today")}
          </Button>
        )}

        <Button
          unstyled
          type="button"
          aria-label={t("common.full_screen")}
          aria-pressed={fullScreenMode}
          className={
            segmentedControls
              ? dateViewControls.fullScreen
              : "flex items-center justify-center rounded-sm border border-custom-border-200 p-1 transition-all hover:bg-custom-background-80"
          }
          onClick={toggleFullScreenMode}
        >
          <FullScreenIcon className={segmentedControls ? "size-3.5" : "size-4"} />
        </Button>
      </div>
    </Row>
  );
});

import { useContext } from "react";
import { observer } from "mobx-react";
import type { TIssue } from "@plane/types";
import { StateDropdown } from "@/components/dropdowns/state/dropdown";
import { CoachingCardStageContext } from "../kanban/coaching-card-stage-context";
import { COACHING_CARD_TYPES } from "../kanban/coaching-card-types";
import { useCoachingCardStageAction } from "../kanban/use-coaching-card-stage-action";
import { CardRecipients } from "../list/card-recipients";

const columns = [
  "Stage",
  "Card type",
  "Priority",
  "Roster",
  "Clips",
  "Source",
  "Season",
  "Level",
  "Program",
  "Sport",
] as const;

export const CoachingCardHeaders = () => (
  <>
    {columns.map((column) => (
      <th
        key={column}
        scope="col"
        className="h-11 border-r border-custom-border-100 bg-custom-background-90 px-4 text-left text-sm font-medium text-custom-text-200"
      >
        {column}
      </th>
    ))}
  </>
);

type Props = { issue: TIssue; workspaceSlug: string; readOnly: boolean };

export const CoachingCardCells = observer(({ issue, workspaceSlug, readOnly }: Props) => {
  const config = useContext(CoachingCardStageContext);
  const projectId = issue.project_id ?? "";
  const { moveToStage, isMoving } = useCoachingCardStageAction({
    issue,
    config,
    workspaceSlug,
    projectId,
    onChanged: () => window.dispatchEvent(new CustomEvent("coaching-card-updated", { detail: { projectId } })),
  });
  const card = issue.coaching_card_data;
  const type = COACHING_CARD_TYPES[card?.card_type ?? ""];
  const source = card?.source_media?.title || card?.source_issue?.name;
  const values: Record<(typeof columns)[number], React.ReactNode> = {
    Stage: (
      <div className="h-5 w-fit">
        <StateDropdown
          buttonContainerClassName="max-w-40 truncate"
          projectId={projectId}
          value={issue.state_id}
          onChange={moveToStage}
          disabled={readOnly || !config || isMoving}
          buttonVariant="border-with-text"
          showTooltip
        />
      </div>
    ),
    "Card type": (
      <span className={type?.textClass} title={card?.card_type}>
        {type?.label || card?.card_type || "—"}
      </span>
    ),
    Priority: (
      <span className={card?.priority === "Game Plan Critical" ? "font-medium text-red-500" : undefined}>
        {card?.priority || "—"}
      </span>
    ),
    Roster: (
      <div className="flex items-center gap-2">
        <CardRecipients issue={issue} workspaceSlug={workspaceSlug} readOnly={readOnly} />
      </div>
    ),
    Clips: card?.playlists?.reduce((count, playlist) => count + playlist.clips.length, 0) ?? 0,
    Source: (
      <div className="max-w-60 truncate" title={source}>
        {source || "—"}
      </div>
    ),
    Season: issue.year || card?.metadata?.season,
    Level: issue.level || card?.metadata?.level,
    Program: issue.program || card?.metadata?.program,
    Sport: issue.sport || card?.sport || card?.metadata?.sport,
  };

  return (
    <>
      {columns.map((column) => (
        <td
          key={column}
          tabIndex={0}
          className="h-11 border-b-[0.5px] border-r border-custom-border-100 px-4 text-xs text-custom-text-200"
        >
          {values[column] ?? "—"}
        </td>
      ))}
    </>
  );
});

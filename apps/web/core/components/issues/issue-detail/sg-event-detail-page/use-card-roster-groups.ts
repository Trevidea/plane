import { useMemo } from "react";
import useSWR from "swr";
import type { IRosterPlayer, IRosterPlayerGroup } from "@plane/types";
import {
  groupPositions,
  positionColor,
  positionGroups,
  positionName,
} from "@/plane-web/features/roster/utils/roster-group-positions";
import { isRosterGroupPlayer } from "@/plane-web/features/roster/utils/roster-presentation";
import { RosterService } from "@/services/roster.service";
import type { CardGroupChoice } from "./create-card-model";

const service = new RosterService();

const getCardRosterGroupChoices = (groups: IRosterPlayerGroup[], roster: IRosterPlayer[]): CardGroupChoice[] => {
  const eligiblePlayers = roster.filter(isRosterGroupPlayer);
  const eligibleIds = new Set(eligiblePlayers.map((player) => player.id));
  const positions = positionGroups(eligiblePlayers);
  return [
    ...groups.map((group) => ({
      id: group.id,
      name: group.name,
      color: group.color,
      playerCount: group.player_ids.filter((id) => eligibleIds.has(id)).length,
      assignment: { roster_group_id: group.id },
    })),
    ...groupPositions(positions.keys())
      .filter(Boolean)
      .map((position) => ({
        id: `position:${position}`,
        name: positionName(position),
        color: positionColor(position),
        playerCount: positions.get(position)?.length ?? 0,
        assignment: { position_group: position },
      })),
  ];
};

export const useCardRosterGroups = (
  workspaceSlug: string,
  projectId: string,
  roster: IRosterPlayer[],
  enabled: boolean
) => {
  const query = useSWR(enabled && workspaceSlug && projectId ? ["ROSTER_GROUPS", workspaceSlug, projectId] : null, () =>
    service.getRosterGroups(workspaceSlug, projectId)
  );
  const groups = useMemo(() => getCardRosterGroupChoices(query.data?.groups ?? [], roster), [query.data, roster]);
  return { groups, isLoading: query.isLoading, error: query.error, refresh: query.mutate };
};

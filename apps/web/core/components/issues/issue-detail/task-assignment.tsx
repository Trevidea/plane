"use client";
import { isEqual } from "lodash-es";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Users } from "lucide-react";
import type { TIssue } from "@plane/types";
import { CustomSearchSelect } from "@plane/ui";
import { ButtonAvatars } from "@/components/dropdowns/member/avatar";
import { useMember } from "@/hooks/store/use-member";
import { RosterService } from "@/services/roster.service";

const rosterService = new RosterService();
const PLAYER_PREFIX = "player:";

type Props = {
  issue: Pick<TIssue, "assignee_ids" | "roster_player_ids" | "roster_player_id">;
  workspaceSlug: string;
  projectId: string;
  disabled?: boolean;
  tabIndex?: number;
  onChange: (data: Partial<Pick<TIssue, "assignee_ids" | "roster_player_ids">>) => void;
};

export const TaskAssignment = observer(function TaskAssignment({
  issue,
  workspaceSlug,
  projectId,
  disabled,
  tabIndex,
  onChange,
}: Props) {
  const {
    data: players = [],
    isLoading,
    error,
    mutate,
  } = useSWR(`PROJECT_ROSTER_${workspaceSlug}_${projectId}`, () => rosterService.getRoster(workspaceSlug, projectId), {
    revalidateOnFocus: false,
  });
  const {
    getUserDetails,
    project: { getProjectAssigneeIds, fetchProjectMembers },
  } = useMember();
  const coachIds = getProjectAssigneeIds(projectId);
  useSWR(coachIds ? null : ["task-members", workspaceSlug, projectId], () =>
    fetchProjectMembers(workspaceSlug, projectId)
  );
  const coaches = (coachIds ?? []).map((id) => ({
    value: id,
    name: getUserDetails(id)?.display_name || "Unnamed coach",
    role: "Coach",
  }));
  const roster = players
    .filter((player) => player.program_id === projectId && (player.status === "active" || player.status === "injured"))
    .map((player) => ({
      value: `${PLAYER_PREFIX}${player.id}`,
      name: player.jersey_number ? `#${player.jersey_number} · ${player.player_name}` : player.player_name,
      role: "Roster player",
    }));
  const assignedCoaches = issue.assignee_ids ?? [];
  const playerIds = issue.roster_player_ids ?? (issue.roster_player_id ? [issue.roster_player_id] : []);
  const selected = [...assignedCoaches, ...playerIds.map((id) => PLAYER_PREFIX + id)];
  const names = [
    ...assignedCoaches.map((id) => getUserDetails(id)?.display_name || "Unavailable coach"),
    ...playerIds.map(
      (id) =>
        roster.find((player) => player.value === PLAYER_PREFIX + id)?.name ??
        (isLoading ? "Loading player…" : "Unavailable player")
    ),
  ];
  const label = names.join(", ") || "None";
  const options = [...coaches, ...roster].map(({ value, name, role }) => ({
    value,
    query: `${name} ${role}`,
    content: (
      <span className="flex items-center gap-2">
        <span className="flex-1 truncate">{name}</span>
        <span className="text-custom-text-300">{role}</span>
      </span>
    ),
  }));

  const updateAssignment = (values: string[]) => {
    const nextPlayers = values
      .filter((value) => value.startsWith(PLAYER_PREFIX))
      .map((value) => value.slice(PLAYER_PREFIX.length));
    const nextCoaches = values.filter((value) => !value.startsWith(PLAYER_PREFIX));
    // Only patch the group that changed so an unrelated assignment is preserved.
    onChange({
      ...(!isEqual(nextPlayers, playerIds) && { roster_player_ids: nextPlayers }),
      ...(!isEqual(nextCoaches, assignedCoaches) && { assignee_ids: nextCoaches }),
    });
  };

  const inForm = tabIndex !== undefined;
  return (
    <CustomSearchSelect
      multiple
      tabIndex={tabIndex}
      className={inForm ? "min-w-0 max-w-56" : "w-full min-w-0"}
      buttonClassName={inForm ? "h-7 text-xs" : "border-0 text-sm px-2 py-1"}
      optionsClassName="w-72"
      label={
        <span className="flex min-w-0 items-center gap-1.5" title={label}>
          {inForm && (
            <>
              <Users className="size-3.5 shrink-0" />
              <span className="shrink-0 whitespace-nowrap">Assign to</span>
            </>
          )}
          {assignedCoaches.length > 0 && (!inForm || selected.length === 1) && (
            <ButtonAvatars showTooltip userIds={assignedCoaches} />
          )}
          <span className="min-w-0 truncate">{inForm && names.length > 1 ? `${names.length} selected` : label}</span>
        </span>
      }
      value={selected}
      onChange={updateAssignment}
      options={options}
      disabled={disabled}
      footerOption={
        <>
          {error && (
            <button type="button" className="px-3 py-1 text-custom-primary-100" onClick={() => void mutate()}>
              Retry loading roster
            </button>
          )}
          {selected.length > 0 && (
            <button
              type="button"
              className="block w-full px-3 py-1 text-left text-custom-text-300 hover:bg-custom-background-80"
              onClick={() => onChange({ assignee_ids: [], roster_player_ids: [] })}
            >
              Clear assignments
            </button>
          )}
        </>
      }
    />
  );
});

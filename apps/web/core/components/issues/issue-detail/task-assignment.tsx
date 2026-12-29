"use client";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Users } from "lucide-react";
import type { TIssue } from "@plane/types";
import { CustomSearchSelect } from "@plane/ui";
import { ButtonAvatars } from "@/components/dropdowns/member/avatar";
import { useMember } from "@/hooks/store/use-member";
import { RosterService } from "@/services/roster.service";

const rosterService = new RosterService();

type Props = {
  issue: Pick<TIssue, "assignee_ids" | "roster_player_id">;
  workspaceSlug: string;
  projectId: string;
  disabled?: boolean;
  tabIndex?: number;
  onChange: (data: Partial<Pick<TIssue, "assignee_ids" | "roster_player_id">>) => void;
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
      value: `player:${player.id}`,
      name: player.jersey_number ? `#${player.jersey_number} · ${player.player_name}` : player.player_name,
      role: "Roster player",
    }));
  const assignedCoaches = issue.assignee_ids ?? [];
  const assignedPlayer = issue.roster_player_id ? `player:${issue.roster_player_id}` : null;
  const selected = assignedPlayer ? [...assignedCoaches, assignedPlayer] : [...assignedCoaches];
  const names = assignedCoaches.map((id) => getUserDetails(id)?.display_name || "Unavailable coach");
  if (assignedPlayer) {
    names.push(
      roster.find((player) => player.value === assignedPlayer)?.name ??
        (isLoading ? "Loading player…" : "Unavailable player")
    );
  }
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

  // Coaches are multi-select. Choosing another player replaces the current roster link.
  const updateAssignment = (values: string[]) => {
    const newPlayer = values.find((value) => value.startsWith("player:") && value !== assignedPlayer);
    if (newPlayer) onChange({ roster_player_id: newPlayer.slice("player:".length) });
    else if (assignedPlayer && !values.includes(assignedPlayer)) onChange({ roster_player_id: null });
    else onChange({ assignee_ids: values.filter((value) => value !== assignedPlayer) });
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
          {assignedCoaches.length > 0 && <ButtonAvatars showTooltip userIds={assignedCoaches} />}
          <span className="min-w-0 truncate">{label}</span>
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
              onClick={() => onChange({ assignee_ids: [], roster_player_id: null })}
            >
              Clear assignments
            </button>
          )}
        </>
      }
    />
  );
});

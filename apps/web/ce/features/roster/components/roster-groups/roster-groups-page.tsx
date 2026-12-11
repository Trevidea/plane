"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { observer } from "mobx-react";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { ArrowRight, Copy, Link2, Pencil, Plus, Trash2 } from "lucide-react";
import { TOAST_TYPE, dismissToast, setToast } from "@plane/propel/toast";
import type {
  IRosterGroupDetails,
  IRosterPlayer,
  IRosterPlayerGroup,
  TRosterGroupMembershipChanges,
} from "@plane/types";
import { AlertModalCore, Button, CustomMenu } from "@plane/ui";
import { PageHead } from "@/components/core/page-title";
import { useUserReadOnly } from "@/hooks/use-user-readonly";
import { RosterService } from "@/services/roster.service";
import { useRoster } from "../../store/roster-context";
import { isRosterGroupPlayer } from "../../utils/roster-presentation";
import { AddPlayerModal, DeleteAccountModal, DeletePlayerModal } from "../roster-modals";
import { RosterPlayerDetails } from "../roster-player-details";
import { groupPositions, plural, positionColor, positionGroups, positionName } from "./group-controls";
import type { GroupView } from "./group-controls";
import { GroupDialog } from "./group-dialog";
import type { TGroupDialog } from "./group-dialog";
import { GroupMembers, useGroupMemberDisplay } from "./group-members";
import type { MembershipAction } from "./group-members";
import { GroupOverview, GroupPageHeader, useGroupOverview } from "./group-overview";

const service = new RosterService();
const EMPTY_GROUPS: IRosterPlayerGroup[] = [];

const errorMessage = (error: unknown): string => {
  const data = (error as { response?: { data?: Record<string, unknown> } } | undefined)?.response?.data;
  if (data && typeof data === "object") {
    const message = Object.values(data)
      .flat(2)
      .find((value): value is string => typeof value === "string");
    if (message) return message;
  }
  return "The group change could not be saved. Please try again.";
};

const publishChange = (title: string, undo?: () => Promise<boolean>) => {
  const id = setToast({
    type: TOAST_TYPE.SUCCESS,
    title,
    actionItems: undo && (
      <button
        type="button"
        className="rounded px-2 py-1 text-xs font-semibold hover:underline"
        onClick={async () => {
          if ((await undo()) && id) dismissToast(id);
        }}
      >
        Undo
      </button>
    ),
  });
};

export const RosterGroupsPage = observer(() => {
  const { workspaceSlug, projectId, allPlayers, canManage, isLoading } = useRoster();
  const readOnly = useUserReadOnly();
  const href = `/${workspaceSlug}/projects/${projectId}/roster/groups`;
  return (
    <>
      <PageHead title="Roster groups" />
      {canManage && !readOnly ? (
        <GroupsPanel
          key={`${workspaceSlug}:${projectId}`}
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          href={href}
          allPlayers={allPlayers}
          loadingPlayers={isLoading}
        />
      ) : (
        <>
          <GroupPageHeader workspaceSlug={workspaceSlug} projectId={projectId} href={href} />
          <p className="p-6 text-sm text-custom-text-300">Program staff can view and manage roster groups.</p>
        </>
      )}
    </>
  );
});

const GroupsPanel = ({
  workspaceSlug,
  projectId,
  href,
  allPlayers,
  loadingPlayers,
}: {
  workspaceSlug: string;
  projectId: string;
  href: string;
  allPlayers: IRosterPlayer[];
  loadingPlayers: boolean;
}) => {
  const router = useRouter();
  const groupId = useSearchParams().get("group");
  const scope = [workspaceSlug, projectId] as const;
  const { data, error, isLoading, mutate } = useSWR(["ROSTER_GROUPS", ...scope], () =>
    service.getRosterGroups(...scope)
  );
  const customGroups = data?.groups ?? EMPTY_GROUPS;
  const managers = data?.managers ?? [];
  const players = useMemo(() => allPlayers.filter(isRosterGroupPlayer), [allPlayers]);
  const byPosition = useMemo(() => positionGroups(players), [players]);
  const positions = useMemo(() => groupPositions(byPosition.keys()).filter(Boolean), [byPosition]);
  const groups = useMemo<GroupView[]>(
    () => [
      ...customGroups.map((group) => {
        const ids = new Set(group.player_ids);
        return { ...group, custom: group, players: players.filter((player) => ids.has(player.id)) };
      }),
      ...positions.map((position) => ({
        id: `position:${position}`,
        name: positionName(position),
        color: positionColor(position),
        description: "This group updates automatically when player positions change in the roster.",
        players: byPosition.get(position) ?? [],
      })),
    ],
    [byPosition, customGroups, players, positions]
  );
  const active = groups.find((group) => group.id === groupId);
  const [dialog, setDialog] = useState<TGroupDialog | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<IRosterPlayerGroup | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const overview = useGroupOverview();
  const display = useGroupMemberDisplay();
  const detailPlayer = players.find((player) => player.id === detailId);
  const closeDetails = useCallback(() => setDetailId(null), []);

  useEffect(() => setDetailId(null), [groupId]);

  const groupHref = (group: Pick<GroupView, "id">) => `${href}?group=${encodeURIComponent(group.id)}`;
  const copyLink = async (group: GroupView) => {
    try {
      await navigator.clipboard.writeText(new URL(groupHref(group), window.location.origin).toString());
      publishChange("Group link copied");
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not copy the group link" });
    }
  };

  const showDialog = (value: TGroupDialog) => {
    setDialogError(null);
    setDialogKey((key) => key + 1);
    setDialog(value);
  };

  const storeGroups = async (...updatedGroups: IRosterPlayerGroup[]) => {
    await mutate((current) => {
      if (!current) return current;
      const byId = new Map(current.groups.map((group) => [group.id, group]));
      for (const group of updatedGroups) byId.set(group.id, group);
      return { ...current, groups: [...byId.values()] };
    });
  };

  const removeGroup = async (id: string) => {
    await service.deleteRosterGroup(...scope, id);
    await mutate((current) => current && { ...current, groups: current.groups.filter((group) => group.id !== id) });
  };

  const execute = async (operation: () => Promise<void>, inDialog = false) => {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setDialogError(null);
    try {
      await operation();
      return true;
    } catch (failure) {
      if ((failure as { response?: { status?: number } } | undefined)?.response?.status === 409) void mutate();
      const message = errorMessage(failure);
      if (inDialog) setDialogError(message);
      else setToast({ type: TOAST_TYPE.ERROR, title: "Group change failed", message });
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const applyMembership = async (action: MembershipAction, target: IRosterPlayerGroup, ids: string[]) => {
    const update = { group_id: target.id, player_ids: ids };
    const changes: TRosterGroupMembershipChanges = action === "remove" ? { remove: update } : { add: update };
    if (action === "move" && active?.custom) {
      changes.remove = { group_id: active.custom.id, player_ids: ids, expected_updated_at: active.custom.updated_at };
    }
    const result = await service.changeRosterGroupMemberships(...scope, changes);
    await storeGroups(...result.groups);
    if (!result.added && !result.removed) {
      setToast({ type: TOAST_TYPE.INFO, title: "Group memberships are already up to date" });
      return;
    }
    const summaries = {
      add: `Added ${plural(result.added, "player")} to`,
      copy: `Copied ${plural(result.added, "player")} to`,
      move: `Moved ${plural(result.removed, "player")} to`,
      remove: `Removed ${plural(result.removed, "player")} from`,
    };
    publishChange(`${summaries[action]} ${target.name}`, () =>
      execute(async () => {
        const reverted = await service.changeRosterGroupMemberships(...scope, result.undo);
        await storeGroups(...reverted.groups);
        publishChange("Membership change undone");
      })
    );
  };

  const editGroup = async (group: IRosterPlayerGroup, changes: Partial<IRosterGroupDetails>) => {
    const updated = await service.updateRosterGroup(...scope, group.id, {
      ...changes,
      ...(changes.manager_id === group.manager_id && { manager_id: undefined }),
    });
    await storeGroups(updated);
    publishChange("Group updated");
  };

  const updateGroup = (group: GroupView, changes: Partial<IRosterGroupDetails>) => {
    const custom = group.custom;
    if (custom) void execute(() => editGroup(custom, changes));
  };

  const offerUndoCreation = (group: IRosterPlayerGroup, title: string) =>
    publishChange(`${group.name} created`, () =>
      execute(async () => {
        await removeGroup(group.id);
        if (new URLSearchParams(window.location.search).get("group") === group.id)
          router.replace(href, { scroll: false });
        publishChange(title);
      })
    );

  const saveDialog = (details: IRosterGroupDetails, ids: string[], createMore: boolean) =>
    void execute(async () => {
      if (!dialog) return;
      if (dialog.mode === "create") {
        const group = await service.createRosterGroup(...scope, { ...details, player_ids: ids });
        await storeGroups(group);
        offerUndoCreation(group, "Group creation undone");
        if (createMore) {
          showDialog({
            mode: "create",
            details: { manager_id: details.manager_id, color: details.color },
            createMore: true,
          });
          return;
        }
        router.push(groupHref(group), { scroll: false });
      } else if (dialog.mode === "edit") {
        await editGroup(dialog.group, details);
      } else {
        await applyMembership("add", dialog.group, ids);
      }
      setDialog(null);
    }, true);

  const duplicateGroup = (group: IRosterPlayerGroup) =>
    void execute(async () => {
      const copy = await service.duplicateRosterGroup(...scope, group.id);
      await storeGroups(copy);
      offerUndoCreation(copy, "Group duplication undone");
    });

  const confirmDelete = (group: IRosterPlayerGroup) =>
    void execute(async () => {
      const isActive = active?.id === group.id;
      await removeGroup(group.id);
      setDeleting(null);
      if (isActive) router.replace(href, { scroll: false });
      publishChange(`${group.name} deleted`, () =>
        execute(async () => {
          await storeGroups(await service.restoreRosterGroup(...scope, group.id));
          if (isActive) router.replace(groupHref(group), { scroll: false });
          publishChange(`${group.name} restored`);
        })
      );
    });

  const quickActions = (group: GroupView) => {
    const custom = group.custom;
    return (
      <CustomMenu
        ellipsis
        noBorder
        ariaLabel={`Actions for ${group.name}`}
        placement="bottom-end"
        closeOnSelect
        disabled={busy}
      >
        {active?.id !== group.id && (
          <CustomMenu.MenuItem onClick={() => router.push(groupHref(group), { scroll: false })}>
            <span className="flex items-center gap-2">
              <ArrowRight size={14} /> Open
            </span>
          </CustomMenu.MenuItem>
        )}
        <CustomMenu.MenuItem onClick={() => void copyLink(group)}>
          <span className="flex items-center gap-2">
            <Link2 size={14} /> Copy link
          </span>
        </CustomMenu.MenuItem>
        {custom ? (
          <>
            <CustomMenu.MenuItem onClick={() => showDialog({ mode: "add", group: custom })}>
              <span className="flex items-center gap-2">
                <Plus size={14} /> Add players
              </span>
            </CustomMenu.MenuItem>
            <CustomMenu.MenuItem onClick={() => showDialog({ mode: "edit", group: custom })}>
              <span className="flex items-center gap-2">
                <Pencil size={14} /> Edit
              </span>
            </CustomMenu.MenuItem>
            <CustomMenu.MenuItem onClick={() => duplicateGroup(custom)}>
              <span className="flex items-center gap-2">
                <Copy size={14} /> Make a copy
              </span>
            </CustomMenu.MenuItem>
            <CustomMenu.MenuItem className="text-red-500" onClick={() => setDeleting(custom)}>
              <span className="flex items-center gap-2">
                <Trash2 size={14} /> Delete
              </span>
            </CustomMenu.MenuItem>
          </>
        ) : (
          <CustomMenu.MenuItem
            onClick={() =>
              showDialog({
                mode: "create",
                playerIds: group.players.map((player) => player.id),
                details: { name: `${group.name} group` },
              })
            }
          >
            <span className="flex items-center gap-2">
              <Copy size={14} /> Copy players to a new group
            </span>
          </CustomMenu.MenuItem>
        )}
      </CustomMenu>
    );
  };

  const loading = isLoading || (loadingPlayers && !allPlayers.length);
  return (
    <div className="roster-surface @container/groups relative flex min-h-0 flex-1 flex-col overflow-hidden bg-custom-background-100 text-custom-text-100">
      {loading || (error && !data) ? (
        <>
          <GroupPageHeader workspaceSlug={workspaceSlug} projectId={projectId} href={href} />
          {loading ? (
            <p role="status" className="p-6 text-sm text-custom-text-300">
              Loading groups…
            </p>
          ) : (
            <div className="flex items-center gap-3 p-6 text-sm">
              <p role="alert">Roster groups could not be loaded.</p>
              <Button variant="neutral-primary" size="sm" onClick={() => void mutate()}>
                Try again
              </Button>
            </div>
          )}
        </>
      ) : active ? (
        <GroupMembers
          key={active.id}
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          href={href}
          groupHref={groupHref}
          group={active}
          groups={groups}
          managers={managers}
          busy={busy}
          display={display}
          quickActions={quickActions}
          copyLink={() => void copyLink(active)}
          onAdd={() => active.custom && showDialog({ mode: "add", group: active.custom })}
          onDelete={() => active.custom && setDeleting(active.custom)}
          onEdit={(changes) => updateGroup(active, changes)}
          onPlayer={setDetailId}
          onCreate={(ids) => showDialog({ mode: "create", playerIds: ids })}
          onMembership={(action, target, ids) => execute(() => applyMembership(action, target, ids))}
        />
      ) : (
        <GroupOverview
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          href={href}
          groupHref={groupHref}
          groups={groups}
          managers={managers}
          view={overview}
          busy={busy}
          onCreate={() => showDialog({ mode: "create" })}
          onEdit={updateGroup}
          quickActions={quickActions}
        />
      )}
      {dialog && (
        <GroupDialog
          key={dialogKey}
          dialog={dialog}
          players={players}
          positions={positions}
          managers={managers}
          busy={busy}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSave={saveDialog}
        />
      )}
      {deleting && (
        <AlertModalCore
          isOpen
          title={`Delete ${deleting.name}?`}
          content="Its players stay on the roster."
          primaryButtonText={{ default: "Delete group", loading: "Deleting" }}
          isSubmitting={busy}
          handleClose={() => !busy && setDeleting(null)}
          handleSubmit={() => confirmDelete(deleting)}
        />
      )}
      {detailPlayer && <RosterPlayerDetails player={detailPlayer} onClose={closeDetails} />}
      <AddPlayerModal onViewPlayer={setDetailId} />
      <DeletePlayerModal />
      <DeleteAccountModal />
    </div>
  );
};

import { useState } from "react";
import { Check, ChevronDown, UserRound, UsersRound, X } from "lucide-react";
import { Dialog } from "@headlessui/react";
import type { IRosterGroupDetails, IRosterGroupsResponse, IRosterPlayer, IRosterPlayerGroup } from "@plane/types";
import { Button, EModalWidth, ModalCore, cn } from "@plane/ui";
import {
  FIELD_STYLE,
  GROUP_COLORS,
  GroupCheckbox,
  GroupChip,
  GroupIcon,
  GroupPopover,
  GroupSearch,
  PlayerAvatar,
  PositionFilters,
  matchesPlayer,
  playerPosition,
  plural,
  positionName,
  togglePlayers,
} from "./group-controls";

export type TGroupDialog =
  | { mode: "create"; playerIds?: string[]; details?: Partial<IRosterGroupDetails>; createMore?: boolean }
  | { mode: "edit" | "add"; group: IRosterPlayerGroup };

type Props = {
  dialog: TGroupDialog;
  players: IRosterPlayer[];
  positions: string[];
  managers: IRosterGroupsResponse["managers"];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (details: IRosterGroupDetails, playerIds: string[], createMore: boolean) => void;
};

export const GroupDialog = ({ dialog, players, positions, managers, busy, error, onClose, onSave }: Props) => {
  const group = "group" in dialog ? dialog.group : null;
  const isCreate = dialog.mode === "create";
  const isAdd = dialog.mode === "add";
  const seed = isCreate ? dialog.details : group;
  const [details, setDetails] = useState<IRosterGroupDetails>(() => ({
    name: seed?.name ?? "",
    description: seed?.description ?? "",
    color: seed?.color ?? "#3f76ff",
    manager_id: seed?.manager_id ?? null,
  }));
  const [checked, setChecked] = useState(isCreate ? (dialog.playerIds ?? []) : []);
  const [search, setSearch] = useState("");
  const [position, setPosition] = useState("");
  const [createMore, setCreateMore] = useState(isCreate && (dialog.createMore ?? false));
  const alreadyInGroup = new Set(isAdd ? group?.player_ids : []);
  const checkedSet = new Set(checked);
  const selected = players.filter((player) => checkedSet.has(player.id) && !alreadyInGroup.has(player.id));
  const shown = players.filter((player) => matchesPlayer(player, search, position));
  const selectable = shown.filter((player) => !alreadyInGroup.has(player.id)).map((player) => player.id);
  const allSelected = selectable.length > 0 && selectable.every((id) => checkedSet.has(id));
  const title = isCreate ? "Create group" : isAdd ? `Add players to ${group?.name}` : "Edit group";
  const manager = managers.find((candidate) => candidate.id === details.manager_id);

  const toggle = (ids: string[]) => setChecked((current) => togglePlayers(current, ids));
  const selectedChips = selected.length > 0 && (
    <div className="flex flex-wrap gap-1.5">
      {selected.slice(0, 8).map((player) => (
        <span
          key={player.id}
          className="flex items-center gap-1.5 rounded-full bg-custom-background-90 py-0.5 pl-1 pr-2 text-xs"
        >
          <PlayerAvatar player={player} />
          <span>{player.player_name}</span>
          <button
            type="button"
            aria-label={`Deselect ${player.player_name}`}
            onClick={() => toggle([player.id])}
            disabled={busy}
          >
            <X size={12} />
          </button>
        </span>
      ))}
      {selected.length > 8 && <GroupChip>{selected.length - 8} more</GroupChip>}
    </div>
  );

  const playerList = (
    <div className={cn("overflow-auto", isAdd ? "max-h-[45vh] min-h-28 px-3 pb-2" : "max-h-64")}>
      {shown.map((player) => {
        const alreadyIn = alreadyInGroup.has(player.id);
        const on = checkedSet.has(player.id);
        return (
          <label
            key={player.id}
            className={cn(
              "flex min-h-9 items-center gap-2 rounded px-2 py-1 text-sm",
              alreadyIn ? "opacity-60" : "cursor-pointer hover:bg-custom-background-90",
              on && "bg-custom-primary-100/10"
            )}
          >
            <GroupCheckbox
              aria-label={`Select ${player.player_name}`}
              checked={on || alreadyIn}
              disabled={busy || alreadyIn}
              onChange={() => toggle([player.id])}
            />
            <span className="w-8 shrink-0 font-mono text-xs text-custom-text-400">
              {player.jersey_number ? `#${player.jersey_number}` : "—"}
            </span>
            <PlayerAvatar player={player} />
            <span className="min-w-0 flex-1 truncate">{player.player_name}</span>
            {alreadyIn ? (
              <span className="text-xs text-custom-text-400">Already in group</span>
            ) : (
              player.position && <GroupChip>{isAdd ? positionName(playerPosition(player)) : player.position}</GroupChip>
            )}
          </label>
        );
      })}
      {!shown.length && <p className="p-5 text-center text-sm text-custom-text-300">No linked players match.</p>}
    </div>
  );

  return (
    <ModalCore isOpen width={EModalWidth.XXL} handleClose={() => !busy && onClose()}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || (isAdd ? !selected.length : !details.name.trim())) return;
          onSave(
            { ...details, name: details.name.trim(), description: details.description.trim() },
            selected.map((player) => player.id),
            createMore
          );
        }}
      >
        <div className={cn("flex items-center justify-between gap-3 px-5 pb-2 pt-4", isAdd && "sr-only")}>
          <Dialog.Title className="text-sm font-semibold">{title}</Dialog.Title>
          {!isAdd && (
            <button
              type="button"
              aria-label="Close dialog"
              onClick={onClose}
              disabled={busy}
              className="grid size-7 place-items-center rounded text-custom-text-400 hover:bg-custom-background-90"
            >
              <X size={16} />
            </button>
          )}
        </div>
        {isAdd ? (
          <>
            <div className="border-b border-custom-border-200 px-4 py-3">
              <GroupSearch label="Search players by name or number" value={search} onChange={setSearch} autoFocus />
            </div>
            <div className="space-y-3 px-4 py-3">
              {selectedChips}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <PositionFilters positions={positions} value={position} onChange={setPosition} />
                <button
                  type="button"
                  className="shrink-0 text-xs font-medium text-custom-primary-300 hover:underline disabled:opacity-50"
                  disabled={!selectable.length || busy}
                  onClick={() => toggle(selectable)}
                >
                  {allSelected ? "Clear" : "Select"} all {selectable.length}
                </button>
              </div>
            </div>
            {playerList}
          </>
        ) : (
          <div className="space-y-2.5 px-5 pb-4">
            <input
              aria-label="Group name"
              maxLength={120}
              required
              autoFocus
              value={details.name}
              placeholder="Group name"
              onChange={(event) => setDetails({ ...details, name: event.target.value })}
              className={FIELD_STYLE}
            />
            <textarea
              aria-label="Description"
              placeholder="Click to add a description"
              maxLength={1000}
              rows={3}
              value={details.description}
              onChange={(event) => setDetails({ ...details, description: event.target.value })}
              className={FIELD_STYLE}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <GroupPopover
                align="left"
                label={
                  <>
                    <UserRound size={13} />
                    {manager?.name || (details.manager_id && group?.manager_name) || "Managed by"}
                    <ChevronDown size={12} />
                  </>
                }
              >
                {(close) =>
                  [{ id: null, name: "No manager" }, ...managers].map((member) => (
                    <button
                      key={member.id ?? "none"}
                      type="button"
                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-custom-background-90"
                      onClick={() => {
                        setDetails({ ...details, manager_id: member.id });
                        close();
                      }}
                    >
                      {member.name}
                      {member.id === details.manager_id && <Check size={13} />}
                    </button>
                  ))
                }
              </GroupPopover>
              <GroupPopover
                align="left"
                label={
                  <>
                    <span className="size-3 rounded" style={{ backgroundColor: details.color }} /> Color{" "}
                    <ChevronDown size={12} />
                  </>
                }
              >
                {(close) => (
                  <div className="grid grid-cols-9 gap-1.5 p-2">
                    {Object.entries(GROUP_COLORS).map(([color, name]) => (
                      <button
                        key={color}
                        aria-label={name}
                        aria-pressed={details.color === color}
                        title={name}
                        type="button"
                        className="grid size-5 place-items-center rounded text-black"
                        style={{ backgroundColor: color }}
                        onClick={() => {
                          setDetails({ ...details, color });
                          close();
                        }}
                      >
                        {color === details.color && <Check size={13} />}
                      </button>
                    ))}
                  </div>
                )}
              </GroupPopover>
              {isCreate && (
                <GroupPopover
                  align="left"
                  label={
                    <>
                      <UsersRound size={13} />
                      {selected.length ? plural(selected.length, "player") : "Players"}
                      <ChevronDown size={12} />
                    </>
                  }
                >
                  <GroupSearch value={search} onChange={setSearch} label="Search players or type a position" />
                  <div className="flex flex-wrap gap-1 p-1.5">
                    {positions.map((value) => {
                      const ids = players
                        .filter((player) => playerPosition(player) === value)
                        .map((player) => player.id);
                      const on = ids.every((id) => checkedSet.has(id));
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-label={`Select all ${positionName(value).toLocaleLowerCase()}`}
                          aria-pressed={on}
                          onClick={() => toggle(ids)}
                          className={cn(
                            "rounded border border-custom-border-200 px-1.5 py-0.5 text-xs",
                            on && "bg-custom-primary-100 text-white"
                          )}
                        >
                          {value}
                        </button>
                      );
                    })}
                  </div>
                  {playerList}
                </GroupPopover>
              )}
            </div>
            {selectedChips}
          </div>
        )}
        {error && (
          <p role="alert" className="border-t border-custom-border-200 px-5 py-2 text-sm text-red-500">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-custom-border-200 px-5 py-3">
          {isCreate && (
            <label className="flex items-center gap-2 text-xs">
              <GroupCheckbox checked={createMore} disabled={busy} onChange={() => setCreateMore(!createMore)} />
              Create more
            </label>
          )}
          {isAdd && group && (
            <span className="inline-flex items-center gap-1.5 text-xs text-custom-text-300">
              Adding to <GroupIcon color={group.color} size={18} />
              <strong className="text-custom-text-100">{group.name}</strong>
            </span>
          )}
          <Button
            className="ml-auto"
            type="button"
            variant="neutral-primary"
            size="sm"
            disabled={busy}
            onClick={onClose}
          >
            {isAdd ? "Cancel" : "Discard"}
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={busy}
            disabled={busy || (isAdd ? !selected.length : !details.name.trim())}
          >
            {isAdd ? `Add ${selected.length || ""} selected`.replace(/\s+/g, " ") : isCreate ? "Save" : "Update group"}
          </Button>
        </div>
      </form>
    </ModalCore>
  );
};

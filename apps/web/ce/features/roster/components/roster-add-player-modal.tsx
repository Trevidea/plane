"use client";

import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { LoaderCircle, Plus, Search, TriangleAlert, UserCheck, X } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { Button } from "@plane/propel/button";
import type { TRosterPlayerStatus } from "@plane/types";
import {
  Avatar,
  Button as UnstyledButton,
  CustomSelect,
  EModalPosition,
  EModalWidth,
  Input,
  ModalCore,
  TextArea,
  ToggleSwitch,
} from "@plane/ui";
import { checkEmailValidity, getFileURL } from "@plane/utils";
import { useUserPermissions } from "@/hooks/store/user";
import { RosterService } from "@/services/roster.service";
import { STATUS_SELECT_OPTIONS } from "../constants/roster.constants";
import type { TRosterFormState } from "../store/roster-context";
import { getRosterFormState, useRoster } from "../store/roster-context";
import { findRosterJerseyConflict } from "../utils/roster-jersey";
import { formatTimestamp, getRosterDisplayEmail, toDisplayStatus } from "../utils/roster.utils";

const rosterService = new RosterService();
const Field = ({
  children,
  label,
  id,
  className = "",
}: {
  children: ReactNode;
  label: string;
  id: string;
  className?: string;
}) => (
  <div className={`space-y-2 ${className}`}>
    <label htmlFor={id} className="text-xs font-medium text-custom-text-100">
      {label}
    </label>
    {children}
  </div>
);
const inputClass =
  "w-full border-custom-border-200 bg-custom-background-100 text-custom-text-100 placeholder-custom-text-200";
const KEEP_UNLINKED = "unlinked";
const normalizeName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

const AccountOption = ({
  checked,
  onSelect,
  icon,
  title,
  description,
  badge,
}: {
  checked: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  description: string;
  badge?: ReactNode;
}) => (
  <label
    className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2.5 ${
      checked
        ? "border-custom-primary-100 bg-custom-primary-100/10"
        : "border-custom-border-200 bg-custom-background-100 hover:bg-custom-background-80"
    }`}
  >
    <input
      type="radio"
      name="roster-account-choice"
      checked={checked}
      onChange={onSelect}
      className="shrink-0 accent-custom-primary-100"
    />
    <span className="shrink-0" aria-hidden="true">
      {icon}
    </span>
    <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <span className="min-w-0">
        <span className="block break-words text-sm font-medium text-custom-text-100">{title}</span>
        <span className="block break-words text-xs text-custom-text-200">{description}</span>
      </span>
      {badge}
    </span>
  </label>
);

type AddPlayerModalProps = {
  isOpen?: boolean;
  onClose?: () => void;
  onViewPlayer: (id: string) => void;
};

export const AddPlayerModal = observer(({ isOpen, onClose, onViewPlayer }: AddPlayerModalProps) => {
  const {
    editingPlayer,
    isAddPlayerModalOpen,
    isSubmitting,
    canManage,
    closePlayerModal,
    submitPlayer,
    workspaceSlug,
    projectId,
    allPlayers,
  } = useRoster();
  const { allowPermissions } = useUserPermissions();
  const modalOpen = isOpen ?? isAddPlayerModalOpen;
  const handleClose = onClose ?? closePlayerModal;
  const [formState, setFormState] = useState<TRosterFormState>(() => getRosterFormState(editingPlayer));
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [isDifferentPerson, setIsDifferentPerson] = useState(false);
  const [addAnother, setAddAnother] = useState(false);
  const [matchSearch, setMatchSearch] = useState<string | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const session = useRef<string | null>(null);
  const canLookup =
    canManage &&
    allowPermissions([EUserPermissions.ADMIN, EUserPermissions.MEMBER], EUserPermissionsLevel.WORKSPACE, workspaceSlug);

  useEffect(() => {
    const key = modalOpen ? JSON.stringify([workspaceSlug, projectId, editingPlayer?.id ?? null]) : null;
    if (session.current === key) return;
    session.current = key;
    if (!modalOpen) return;
    setFormState(getRosterFormState(editingPlayer));
    setFirstName("");
    setLastName("");
    setIsDifferentPerson(false);
    setAddAnother(false);
    setSelectedAccount(null);
    setSaveError(false);
    setMatchSearch(null);
  }, [modalOpen, editingPlayer, projectId, workspaceSlug]);

  const updateField = <K extends keyof TRosterFormState>(key: K, value: TRosterFormState[K]) => {
    setFormState((state) => ({ ...state, [key]: value }));
    setSaveError(false);
    if (key === "class_year" || key === "status" || (key === "email" && !canSearchByName)) {
      setSelectedAccount(null);
      setMatchSearch(null);
    }
  };
  const fullName = editingPlayer ? formState.player_name : `${firstName.trim()} ${lastName.trim()}`.trim();
  const jerseyConflict =
    formState.status === "inactive"
      ? undefined
      : findRosterJerseyConflict(allPlayers, formState.jersey_number, editingPlayer?.id);
  const validName = editingPlayer ? Boolean(fullName.trim()) : Boolean(firstName.trim() && lastName.trim());
  const duplicatePlayers =
    validName && !editingPlayer && !isDifferentPerson
      ? allPlayers.filter(
          (player) => player.status !== "removed" && normalizeName(player.player_name) === normalizeName(fullName)
        )
      : [];
  const graduationYear = formState.class_year.trim();
  const canSearchByName = validName && /^[0-9]{4}$/.test(graduationYear);
  const email = formState.email.trim().toLowerCase();
  const validEmail = checkEmailValidity(email);
  const existingEmailPlayer =
    !editingPlayer && canLookup && validEmail
      ? allPlayers.find(
          (player) =>
            player.status !== "removed" &&
            (player.email?.trim().toLowerCase() === email || player.account_email?.trim().toLowerCase() === email)
        )
      : undefined;
  const matchesLinkedAccount =
    existingEmailPlayer?.user && existingEmailPlayer.account_email?.trim().toLowerCase() === email;
  const loginEmail = !canSearchByName && validEmail ? email : undefined;
  const searchKey = JSON.stringify([workspaceSlug, projectId, fullName, graduationYear, loginEmail]);
  const canSearch = canLookup && formState.status === "active" && (canSearchByName || Boolean(loginEmail));
  const searchActive = modalOpen && !editingPlayer && !existingEmailPlayer && canSearch && matchSearch === searchKey;
  const {
    data: matches,
    error: matchError,
    isValidating: searching,
    mutate: searchAgain,
  } = useSWR(
    searchActive
      ? (["roster-account-matches", workspaceSlug, projectId, fullName, graduationYear, loginEmail] as const)
      : null,
    ([, slug, programId, name, year, accountEmail]) =>
      rosterService.findReturningAccounts(slug, programId, name, year, true, accountEmail),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
  const isSearching = searchActive && (searching || (!matches && !matchError));
  const candidates = searchActive && !isSearching && !matchError ? matches?.results : undefined;
  const confirmed = candidates?.find(({ id }) => id === selectedAccount);
  const emailConflicts = Boolean(
    confirmed && formState.email.trim() && formState.email.trim().toLowerCase() !== confirmed.email.toLowerCase()
  );
  const matchBlocked =
    isSearching ||
    Boolean(candidates?.length && selectedAccount === null) ||
    Boolean(selectedAccount && selectedAccount !== KEEP_UNLINKED && (!confirmed || emailConflicts));
  const cannotSubmit =
    !canManage ||
    !validName ||
    Boolean(jerseyConflict) ||
    Boolean(duplicatePlayers.length) ||
    Boolean(existingEmailPlayer) ||
    matchBlocked;
  const submit = async () => {
    if (isSubmitting || cannotSubmit) return;
    setSaveError(false);
    const saved = await submitPlayer(
      { ...formState, player_name: fullName },
      {
        keepOpen: !editingPlayer && addAnother,
        existingAccountId: confirmed?.id,
        existingAccountMatchType: confirmed?.match_type,
      }
    );
    if (!saved) {
      setSaveError(true);
      return;
    }
    if (!editingPlayer && addAnother) {
      setFormState(getRosterFormState());
      setFirstName("");
      setLastName("");
      setIsDifferentPerson(false);
      setSelectedAccount(null);
      setMatchSearch(null);
      requestAnimationFrame(() => document.getElementById("roster-player-first-name")?.focus());
    }
  };
  const close = () => {
    if (!isSubmitting) handleClose();
  };
  const viewPlayerButton = (playerId: string, accessibleLabel?: string) => (
    <Button
      type="button"
      variant="neutral-primary"
      size="sm"
      aria-label={accessibleLabel}
      onClick={() => {
        close();
        onViewPlayer(playerId);
      }}
    >
      View player
    </Button>
  );

  return (
    <ModalCore
      isOpen={modalOpen}
      handleClose={editingPlayer ? close : undefined}
      position={EModalPosition.TOP}
      width={EModalWidth.XXL}
    >
      <div className="flex items-start justify-between gap-4 border-b border-custom-border-200 px-5 py-4">
        <div>
          <h3 className="text-lg font-semibold text-custom-text-100">{editingPlayer ? "Edit player" : "Add player"}</h3>
          <p className="mt-1 text-sm text-custom-text-100">
            {editingPlayer
              ? "Update this player's roster details."
              : "Add one player to this program. Operators can tag them as soon as you save."}
          </p>
        </div>
        <UnstyledButton
          unstyled
          type="button"
          onClick={close}
          disabled={isSubmitting}
          className="rounded-md p-1.5 text-custom-text-100 hover:bg-custom-background-90"
          aria-label="Close player modal"
        >
          <X className="size-4" />
        </UnstyledButton>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset
          disabled={isSubmitting || !canManage}
          className="grid max-h-[70vh] gap-4 overflow-y-auto p-5 sm:grid-cols-6"
        >
          {editingPlayer ? (
            <Field id="roster-player-name" label="Player name *" className="sm:col-span-6">
              <Input
                id="roster-player-name"
                name="player_name"
                required
                maxLength={255}
                value={formState.player_name}
                onChange={(event) => updateField("player_name", event.target.value)}
                className={inputClass}
                autoFocus
              />
            </Field>
          ) : (
            <>
              <Field id="roster-player-first-name" label="First name *" className="sm:col-span-3">
                <Input
                  id="roster-player-first-name"
                  name="given-name"
                  autoComplete="on"
                  required
                  maxLength={127}
                  value={firstName}
                  onChange={(event) => {
                    setFirstName(event.target.value);
                    setIsDifferentPerson(false);
                    setSelectedAccount(null);
                    setMatchSearch(null);
                  }}
                  className={inputClass}
                  autoFocus
                />
              </Field>
              <Field id="roster-player-last-name" label="Last name *" className="sm:col-span-3">
                <Input
                  id="roster-player-last-name"
                  name="family-name"
                  autoComplete="on"
                  required
                  maxLength={127}
                  value={lastName}
                  onChange={(event) => {
                    setLastName(event.target.value);
                    setIsDifferentPerson(false);
                    setSelectedAccount(null);
                    setMatchSearch(null);
                  }}
                  className={inputClass}
                />
              </Field>
            </>
          )}
          {duplicatePlayers.length > 0 && (
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 sm:col-span-6 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 space-y-2">
                <p role="status" className="break-words text-sm font-semibold text-amber-700 dark:text-amber-400">
                  {duplicatePlayers.length === 1
                    ? `${duplicatePlayers[0].player_name} is already on this roster`
                    : `${duplicatePlayers.length} players with this name are already on this roster`}
                </p>
                {duplicatePlayers.map((player) => {
                  const details = [
                    player.jersey_number && `#${player.jersey_number}`,
                    player.position,
                    player.class_year,
                    player.created_at && `Added ${formatTimestamp(player.created_at)}`,
                  ].filter(Boolean);
                  return (
                    <div key={player.id} className="flex flex-wrap items-center justify-between gap-2">
                      <p className="min-w-0 break-words text-xs text-custom-text-200">
                        {details.join(" · ") || player.player_name}
                      </p>
                      {duplicatePlayers.length > 1 && viewPlayerButton(player.id)}
                    </div>
                  );
                })}
                <p className="text-xs text-custom-text-200">
                  Confirm if you are adding a different person with the same name.
                </p>
              </div>
              <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3 sm:row-start-1">
                {duplicatePlayers.length === 1 && viewPlayerButton(duplicatePlayers[0].id)}
                <Button type="button" variant="neutral-primary" size="sm" onClick={() => setIsDifferentPerson(true)}>
                  Different person
                </Button>
              </div>
            </div>
          )}
          <Field id="roster-player-jersey_number" label="Jersey #" className="sm:col-span-2">
            <Input
              id="roster-player-jersey_number"
              inputMode="numeric"
              value={formState.jersey_number}
              onChange={(event) => updateField("jersey_number", event.target.value)}
              className={inputClass}
              aria-invalid={Boolean(jerseyConflict)}
              aria-describedby="roster-jersey-help"
            />
            <p
              id="roster-jersey-help"
              role={jerseyConflict ? "alert" : undefined}
              className={`text-xs ${jerseyConflict ? "text-red-500" : "text-custom-text-100"}`}
            >
              {jerseyConflict
                ? `#${formState.jersey_number.trim()} is worn by ${jerseyConflict.player_name}.`
                : formState.status === "inactive"
                  ? "Inactive players do not reserve a jersey."
                  : formState.jersey_number.trim()
                    ? "Free on this roster"
                    : "Optional"}
            </p>
          </Field>
          <Field id="roster-player-position" label="Position" className="sm:col-span-2">
            <Input
              id="roster-player-position"
              value={formState.position}
              onChange={(event) => updateField("position", event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field id="roster-player-class_year" label="Grad year / class" className="sm:col-span-2">
            <Input
              id="roster-player-class_year"
              value={formState.class_year}
              onChange={(event) => updateField("class_year", event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field id="roster-player-email" label="Email (optional)" className="sm:col-span-6">
            <Input
              id="roster-player-email"
              name="email"
              type="email"
              maxLength={254}
              value={editingPlayer?.user ? getRosterDisplayEmail(editingPlayer) : formState.email}
              readOnly={Boolean(editingPlayer?.user || editingPlayer?.account_link_held)}
              onChange={(event) => updateField("email", event.target.value)}
              placeholder="player@example.com"
              className={inputClass}
              aria-describedby="roster-player-email-help"
            />
            <p id="roster-player-email-help" className="text-xs text-custom-text-100">
              {editingPlayer?.account_link_held
                ? "This roster identity is held for review."
                : editingPlayer?.user
                  ? "This email belongs to the linked athlete account."
                  : "Optional. Unmatched players can join using a personal invitation or the team link."}
            </p>
          </Field>
          {!editingPlayer && (
            <div
              className="space-y-3 rounded-lg border border-custom-border-200 bg-custom-background-90 p-3 sm:col-span-6"
              aria-live="polite"
            >
              <div className="flex items-center gap-2 text-sm font-medium text-custom-text-100">
                <UserCheck className="size-4" />
                Existing account
              </div>
              {!canLookup ? (
                <p className="text-xs text-custom-text-100">
                  Only authorized roster managers can link an existing account.
                </p>
              ) : (
                <>
                  {!existingEmailPlayer && (!candidates?.length || (saveError && confirmed)) && (
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="button"
                        variant="neutral-primary"
                        size="sm"
                        disabled={!canSearch || isSearching}
                        onClick={() => {
                          setSelectedAccount(null);
                          setSaveError(false);
                          if (searchActive) void searchAgain();
                          else setMatchSearch(searchKey);
                        }}
                      >
                        {isSearching ? <LoaderCircle className="size-4 animate-spin" /> : <Search className="size-4" />}
                        {isSearching
                          ? "Searching accounts…"
                          : candidates?.length
                            ? "Search again"
                            : "Find matching accounts"}
                      </Button>
                      {isSearching ? (
                        <p role="status" className="text-xs text-custom-text-200">
                          {loginEmail
                            ? `Looking for ${loginEmail}.`
                            : `Looking for ${fullName}, class of ${graduationYear}.`}
                        </p>
                      ) : !canSearch ? (
                        <p className="text-xs text-custom-text-200">
                          {formState.status !== "active"
                            ? "Set the player to Active to link an account."
                            : "Enter a login email, or a full name and four-digit graduation year."}
                        </p>
                      ) : null}
                    </div>
                  )}
                  {matchError && (
                    <p role="alert" className="text-xs text-red-500">
                      Account lookup failed. Try again.
                    </p>
                  )}
                  {existingEmailPlayer && (
                    <div className="flex flex-col gap-3 rounded-md border border-custom-border-200 bg-custom-background-100 p-3 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div className="shrink-0">
                          <Avatar
                            size={40}
                            name={existingEmailPlayer.player_name}
                            src={getFileURL(existingEmailPlayer.account_avatar_url ?? "")}
                            showTooltip={false}
                          />
                        </div>
                        <div className="min-w-0 space-y-0.5 break-words">
                          <p className="text-sm font-semibold text-custom-text-100">
                            {existingEmailPlayer.player_name}
                          </p>
                          <p className="text-xs text-custom-text-300">
                            {matchesLinkedAccount ? existingEmailPlayer.account_email : existingEmailPlayer.email}
                          </p>
                          <p role="status" className="text-xs text-custom-text-200">
                            {matchesLinkedAccount
                              ? "This account is already linked to this roster."
                              : "This email is already used by a player on this roster."}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 self-start sm:self-center">
                        {viewPlayerButton(existingEmailPlayer.id, `View player ${existingEmailPlayer.player_name}`)}
                      </div>
                    </div>
                  )}
                  {candidates?.length ? (
                    <fieldset className="min-w-0 space-y-1.5">
                      <legend className="mb-2 text-xs text-custom-text-200">
                        {matches?.has_more ? "Showing the first " : ""}
                        {candidates.length} matching {candidates.length === 1 ? "account" : "accounts"}. Confirm the
                        player&apos;s login email or add them without linking.
                      </legend>
                      {candidates.map(({ id, email, player_name, previous_program, match_type }) => {
                        const name = player_name || fullName;
                        const isSimilar = match_type === "similar";
                        const matchedByEmail = match_type === "email";
                        return (
                          <AccountOption
                            key={id}
                            checked={selectedAccount === id}
                            onSelect={() => setSelectedAccount(id)}
                            icon={<Avatar size={32} name={name} showTooltip={false} />}
                            title={matchedByEmail ? name : `${name} · ${graduationYear}`}
                            description={previous_program ? `${email} · also on ${previous_program}` : email}
                            badge={
                              <span
                                className={`rounded border px-1.5 py-0.5 text-xs ${
                                  isSimilar
                                    ? "border-custom-border-300 text-custom-primary-100"
                                    : "border-green-500/40 text-green-700 dark:text-green-400"
                                }`}
                              >
                                {matchedByEmail
                                  ? "Matching login email"
                                  : isSimilar
                                    ? "Similar name"
                                    : "Same name and year"}
                              </span>
                            }
                          />
                        );
                      })}
                      <AccountOption
                        checked={selectedAccount === KEEP_UNLINKED}
                        onSelect={() => setSelectedAccount(KEEP_UNLINKED)}
                        icon={
                          <span className="flex size-8 items-center justify-center rounded-full bg-custom-background-80">
                            <Plus className="size-4" />
                          </span>
                        }
                        title="None of these"
                        description="Add without linking an account"
                      />
                    </fieldset>
                  ) : candidates ? (
                    <p className="text-xs text-custom-text-200">
                      No matching accounts found. You can add this player without linking an account.
                    </p>
                  ) : null}
                  {emailConflicts && (
                    <p role="alert" className="text-xs text-red-500">
                      Use the selected account&apos;s email or leave the roster email blank.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
          <details className="sm:col-span-6" open={Boolean(editingPlayer)}>
            <summary className="cursor-pointer text-xs font-medium text-custom-text-100">
              More details · height, weight, status and notes
            </summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field id="roster-player-height" label="Height">
                <Input
                  id="roster-player-height"
                  value={formState.height}
                  onChange={(event) => updateField("height", event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field id="roster-player-weight" label="Weight">
                <Input
                  id="roster-player-weight"
                  value={formState.weight}
                  onChange={(event) => updateField("weight", event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field id="roster-player-status" label="Status">
                <CustomSelect
                  value={formState.status}
                  onChange={(value: TRosterPlayerStatus) => updateField("status", value)}
                  label={<span>{toDisplayStatus(formState.status)}</span>}
                  buttonClassName="w-full justify-between rounded-md border-custom-border-200 bg-custom-background-100 px-3 py-2 text-sm text-custom-text-100"
                >
                  {STATUS_SELECT_OPTIONS.map((option) => (
                    <CustomSelect.Option key={option.value} value={option.value}>
                      {option.label}
                    </CustomSelect.Option>
                  ))}
                </CustomSelect>
              </Field>
              <Field id="roster-player-notes" label="Notes" className="sm:col-span-3">
                <TextArea
                  id="roster-player-notes"
                  value={formState.notes}
                  onChange={(event) => updateField("notes", event.target.value)}
                  className={`min-h-28 resize-none ${inputClass}`}
                />
              </Field>
            </div>
          </details>
          {saveError && (
            <p role="alert" className="text-sm text-red-500 sm:col-span-6">
              Player could not be saved. Your details are kept; review the error and try again.
            </p>
          )}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3 border-t border-custom-border-200 px-5 py-4">
          {!editingPlayer && (
            <div className="mr-auto flex items-center gap-2 text-sm text-custom-text-100">
              <ToggleSwitch
                value={addAnother}
                onChange={setAddAnother}
                disabled={isSubmitting}
                label="Add another"
                size="sm"
              />
              Add another
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button variant="neutral-primary" size="sm" type="button" onClick={close} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={isSubmitting} disabled={cannotSubmit}>
              {editingPlayer ? "Save changes" : confirmed ? "Add as linked" : "Add player"}
            </Button>
          </div>
        </div>
      </form>
    </ModalCore>
  );
});

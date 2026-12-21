import { useState } from "react";
import useSWR from "swr";
import { Film, Plus, Trash2 } from "lucide-react";
import type { PlayFilm, ProgramAddress, SavedPlay } from "@/services/playbook.service";
import { playbookError, playbookService } from "@/services/playbook.service";
import { buttonClass, inputClass } from "./fields";
import { FilmField } from "./media-fields";

const keyOf = (item: PlayFilm) => `${item.package_id}/${item.artifact_id}`;
export const filmStatusKey = (address: ProgramAddress, items: PlayFilm[]) => [
  "playbook-film-status",
  address.workspaceSlug,
  address.projectId,
  items.map(keyOf),
];

export function AssignmentFilm({
  address,
  linked,
  selected,
  onChange,
  disabled,
}: {
  address: ProgramAddress;
  linked: SavedPlay["film"];
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
}) {
  const [extras, setExtras] = useState<PlayFilm[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [approvalKey, setApprovalKey] = useState("");
  const [reference, setReference] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const suggestions = [...new Map([...linked, ...extras].map((item) => [keyOf(item), item])).values()];
  const status = useSWR(
    suggestions.length ? filmStatusKey(address, suggestions) : null,
    () => playbookService.filmStatus(address, suggestions),
    { shouldRetryOnError: false }
  );
  const picked = useSWR(
    selected.length ? ["playbook-selected-film", address.workspaceSlug, address.projectId, selected] : null,
    () => playbookService.filmApprovals(address, selected),
    { shouldRetryOnError: false }
  );
  const waiting = disabled || busy;
  const change = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await Promise.all([status.mutate(), picked.mutate()]);
    } catch (failure) {
      setError(playbookError(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <fieldset disabled={waiting} className="grid min-w-0 gap-3 border-t border-custom-border-200 pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Film size={15} /> Film
        </h3>
        <span className="text-xs text-custom-text-300">{selected.length} included</span>
      </div>
      {selected.length > 0 && (
        <ul className="divide-y divide-custom-border-200" aria-label="Included film">
          {selected.map((id, index) => {
            const saved = picked.data?.results.find((row) => row.id === id);
            return (
              <li key={id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                <div className="min-w-0 break-words">
                  <span>{saved?.title || `Selected clip ${index + 1}`}</span>
                  {picked.data && !saved?.available && (
                    <span className="block text-xs text-custom-text-300">No longer approved for sharing</span>
                  )}
                </div>
                <button
                  className={buttonClass}
                  type="button"
                  title="Remove clip"
                  aria-label={`Remove ${saved?.title || `clip ${index + 1}`}`}
                  onClick={() => onChange(selected.filter((item) => item !== id))}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {suggestions.length > 0 && (
        <ul className="divide-y divide-custom-border-200" aria-label="Available film">
          {suggestions.map((item) => {
            const key = keyOf(item);
            const entry = status.data?.results.find((row) => keyOf(row) === key);
            const id = entry?.id;
            const included = Boolean(id && selected.includes(id));
            const title = entry?.title || linked.find((clip) => keyOf(clip) === key)?.title || item.artifact_id;
            return (
              <li key={key} className="grid gap-2 py-2 text-sm">
                <span className="break-words font-medium">{title}</span>
                <span className="text-xs text-custom-text-300">
                  {id
                    ? "Approved for players"
                    : entry?.state === "unavailable"
                      ? "Local MP4 export required"
                      : entry
                        ? "Coach-only: no sharing approval"
                        : "Checking approval…"}
                </span>
                <div className="flex flex-wrap gap-2">
                  {id && !included && (
                    <button
                      type="button"
                      disabled={selected.length >= 8}
                      className={buttonClass}
                      onClick={() => onChange([...selected, id])}
                    >
                      <Plus size={14} /> Include
                    </button>
                  )}
                  {id && status.data?.can_approve && (
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Revoke player sharing for ${title}? This also blocks future playback on previously published cards.`
                          )
                        )
                          return;
                        void change(async () => {
                          await playbookService.revokeFilm(address, id);
                          onChange(selected.filter((value) => value !== id));
                        });
                      }}
                    >
                      Revoke approval
                    </button>
                  )}
                  {entry?.state === "unapproved" && status.data?.can_approve && (
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => {
                        setApprovalKey(key);
                        setReference("");
                        setChecked(false);
                      }}
                    >
                      Approve sharing
                    </button>
                  )}
                </div>
                {approvalKey === key && !id && (
                  <div className="grid gap-2 border-l border-custom-border-200 pl-2">
                    <label className="grid gap-1">
                      Approval reference
                      <input
                        className={inputClass}
                        value={reference}
                        maxLength={240}
                        onChange={(event) => setReference(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.preventDefault();
                        }}
                      />
                    </label>
                    <label className="flex items-start gap-2 text-xs">
                      <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
                      I confirm this version is authorized for sharing with Program players.
                    </label>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={!checked || !reference.trim()}
                      onClick={() =>
                        void change(async () => {
                          const approved = await playbookService.approveFilm(address, item, reference.trim());
                          if (selected.length < 8 && !selected.includes(approved.id))
                            onChange([...selected, approved.id]);
                          setApprovalKey("");
                        })
                      }
                    >
                      Record approval
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className={buttonClass} aria-expanded={browsing} onClick={() => setBrowsing(!browsing)}>
        {browsing ? "Hide Media Library" : "Browse Media Library"}
      </button>
      {browsing && <FilmField address={address} selected={extras} onChange={setExtras} />}
      {(error || status.error || picked.error) && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error || "Could not verify film approvals."}
        </p>
      )}
    </fieldset>
  );
}

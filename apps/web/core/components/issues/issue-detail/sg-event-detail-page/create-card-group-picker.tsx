import { useId, useState } from "react";
import { X } from "lucide-react";
import { Combobox } from "@headlessui/react";
import { Button, Loader } from "@plane/ui";
import { cn } from "@plane/utils";
import { UserGroupIcon } from "@/components/icons/user-group-icon";
import type { CardGroupChoice } from "./create-card-model";

type Props = {
  groups: CardGroupChoice[];
  selectedIds: string[];
  savedGroups?: { id: string; name: string }[];
  onChange: (ids: string[]) => void;
  isLoading: boolean;
  hasError: boolean;
  onRetry: () => void;
  disabled: boolean;
};

export const CreateCardGroupPicker = ({
  groups,
  selectedIds,
  savedGroups,
  onChange,
  isLoading,
  hasError,
  onRetry,
  disabled,
}: Props) => {
  const [query, setQuery] = useState("");
  const statusId = useId();
  const search = query.trim().replace(/^@/, "").trimStart().toLowerCase();
  const hasUnavailableSelection = selectedIds.some(
    (id) => !groups.some((group) => group.id === id && group.playerCount)
  );
  const matches = groups.filter(
    (group) =>
      !selectedIds.includes(group.id) &&
      (group.name.toLowerCase().includes(search) ||
        ("position_group" in group.assignment && group.assignment.position_group.toLowerCase().includes(search)))
  );

  return (
    <Combobox
      as="section"
      value={selectedIds}
      onChange={(ids) => {
        onChange(ids);
        setQuery("");
      }}
      multiple
      disabled={disabled}
    >
      {({ open }) => (
        <>
          <Combobox.Label className="mb-2 block text-sm text-custom-text-200">Groups</Combobox.Label>
          <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-custom-border-300 bg-custom-background-90 p-2 focus-within:border-custom-primary-100">
            {selectedIds.map((id) => {
              const group = groups.find((choice) => choice.id === id);
              const name = group?.name ?? savedGroups?.find((choice) => choice.id === id)?.name ?? "Unavailable group";
              return (
                <span
                  key={id}
                  className="inline-flex max-w-full items-center gap-2 rounded-md border border-custom-border-300 bg-custom-background-80 px-2 py-1 text-xs text-custom-text-100"
                >
                  <UserGroupIcon className="size-4 shrink-0" style={{ color: group?.color }} />
                  <span className="truncate">{name}</span>
                  <Button
                    unstyled
                    type="button"
                    aria-label={`Remove ${name} from recipients`}
                    onClick={() => onChange(selectedIds.filter((selectedId) => selectedId !== id))}
                    disabled={disabled}
                    className="shrink-0 rounded text-custom-text-300 hover:text-custom-text-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-custom-primary-100 disabled:opacity-40"
                  >
                    <X aria-hidden="true" className="size-3" />
                  </Button>
                </span>
              );
            })}
            <Combobox.Input
              aria-describedby={statusId}
              displayValue={() => ""}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Type @ to find groups"
              className="min-w-32 flex-1 bg-transparent px-1 py-0.5 text-xs text-custom-text-100 outline-none placeholder:text-custom-text-300"
            />
          </div>
          {open && query.trim() && !isLoading && !hasError && matches.length > 0 && (
            <Combobox.Options className="vertical-scrollbar scrollbar-sm mt-1 max-h-48 overflow-y-auto overscroll-contain rounded-lg border border-custom-border-300 bg-custom-background-100 p-1">
              {matches.map((group) => (
                <Combobox.Option
                  key={group.id}
                  value={group.id}
                  disabled={!group.playerCount}
                  className={({ active, disabled: unavailable }) =>
                    cn("flex items-center gap-2 rounded px-2 py-1.5 text-xs text-custom-text-100", {
                      "bg-custom-background-80": active,
                      "opacity-40": unavailable,
                      "cursor-pointer": !unavailable,
                    })
                  }
                >
                  <UserGroupIcon className="size-4 shrink-0" style={{ color: group.color }} />
                  <span className="min-w-0 flex-1 truncate" title={group.name}>
                    {group.name}
                  </span>
                  <span className="text-custom-text-300">
                    {group.playerCount} {group.playerCount === 1 ? "player" : "players"}
                  </span>
                </Combobox.Option>
              ))}
            </Combobox.Options>
          )}
          <div id={statusId} role="status" className="mt-1 text-xs text-custom-text-300">
            {hasError ? (
              <>
                Unable to load groups.{" "}
                <Button unstyled type="button" onClick={onRetry} className="text-custom-primary-100 hover:underline">
                  Retry
                </Button>
              </>
            ) : isLoading ? (
              <>
                <span className="sr-only">Loading groups…</span>
                <div aria-hidden="true" className="flex items-center gap-2 py-1 motion-safe:animate-pulse">
                  <Loader.Item width="1rem" height="1rem" className="shrink-0" />
                  <Loader.Item width="min(9rem, 50%)" height="0.75rem" />
                  <Loader.Item width="3rem" height="0.75rem" className="ml-auto shrink-0" />
                </div>
              </>
            ) : hasUnavailableSelection ? (
              "Remove unavailable groups before saving."
            ) : groups.length === 0 ? (
              "No groups are available in this program."
            ) : open && query.trim() && matches.length === 0 ? (
              "No matching groups."
            ) : null}
          </div>
        </>
      )}
    </Combobox>
  );
};

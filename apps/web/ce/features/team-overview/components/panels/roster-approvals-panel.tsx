import Link from "next/link";
import { Check, Users } from "lucide-react";
import { cn } from "@plane/utils";
import { groupPositions, positionName } from "@/plane-web/features/roster/utils/roster-group-positions";
import type { OverviewActions } from "../../hooks/use-overview-actions";
import type { Overview } from "../../model";
import { plural } from "../../model";
import { Empty, linkStyle, Panel, row, success } from "../overview-ui";
import { RequestRow } from "../player-rows";

type Props = Pick<Overview, "groups" | "requests"> & {
  base: string;
  actions: Pick<OverviewActions, "confirm">;
  openPosition: (key: string) => void;
  openRequests: () => void;
};

export function RosterApprovalsPanel({ base, groups, requests, actions, openPosition, openRequests }: Props) {
  return (
    <Panel
      icon={Users}
      title="Roster and approvals"
      hint={requests.length ? plural(requests.length, "pending request") : undefined}
      action={
        <Link className={linkStyle} href={base + "/roster"}>
          Open Roster
        </Link>
      }
    >
      <div>
        {requests.length ? (
          requests.slice(0, 3).map((player) => <RequestRow key={player.id} player={player} actions={actions} />)
        ) : (
          <div className={cn(row, "text-custom-text-300")}>
            <Check size={16} className={success} />
            No join requests waiting.
          </div>
        )}
      </div>
      {requests.length > 3 && (
        <button onClick={openRequests} className={cn(linkStyle, "self-start")}>
          See all {requests.length} requests
        </button>
      )}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        {groupPositions(groups.keys()).map((key) => (
          <button
            key={key}
            type="button"
            aria-haspopup="dialog"
            onClick={() => openPosition(key)}
            className="rounded-lg border border-custom-border-200 bg-custom-background-90 px-3 py-2.5 text-left hover:border-custom-primary-100/60 [[data-theme^=dark]_&]:bg-custom-background-100"
          >
            <strong className="block text-[18px] leading-6">{groups.get(key)!.length}</strong>
            <span className="block break-words text-[11.5px] text-custom-text-300">{positionName(key)}</span>
          </button>
        ))}
      </div>
      {!groups.size && <Empty>Add players to the roster to see position groups.</Empty>}
    </Panel>
  );
}

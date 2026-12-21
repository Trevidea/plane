import { Film } from "lucide-react";
import type { OverviewActions } from "../../hooks/use-overview-actions";
import type { Behind, Player } from "../../model";
import { plural } from "../../model";
import { Empty, linkStyle, Panel } from "../overview-ui";
import { BehindRow } from "../player-rows";

type Props = {
  behind: Behind[];
  actions: Pick<OverviewActions, "eligible" | "nudged" | "nudge">;
  openPlayer: (player: Player) => void;
  openBehind: () => void;
};

export function BehindOnFilmPanel({ behind, actions, openPlayer, openBehind }: Props) {
  return (
    <Panel
      icon={Film}
      title="Behind on film"
      hint={`${plural(behind.length, "player")} with film left to review`}
      action={
        behind.length > 0 && (
          <button className={linkStyle} onClick={openBehind}>
            See all {behind.length}
          </button>
        )
      }
    >
      <div>
        {behind.length ? (
          behind
            .slice(0, 8)
            .map((item) => (
              <BehindRow key={item.player.id} item={item} actions={actions} open={() => openPlayer(item.player)} />
            ))
        ) : (
          <Empty>No players are behind on film.</Empty>
        )}
      </div>
    </Panel>
  );
}

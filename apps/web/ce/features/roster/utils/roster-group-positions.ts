import type { IRosterPlayer } from "@plane/types";

const FOOTBALL_POSITIONS: Record<string, { name: string; color: string }> = {
  QB: { name: "Quarterbacks", color: "#3f76ff" },
  RB: { name: "Running backs", color: "#f59e0b" },
  WR: { name: "Receivers", color: "#22c55e" },
  TE: { name: "Tight ends", color: "#14b8a6" },
  OL: { name: "Offensive line", color: "#ef4444" },
  DL: { name: "Defensive line", color: "#a855f7" },
  LB: { name: "Linebackers", color: "#ec4899" },
  DB: { name: "Secondary", color: "#06b6d4" },
  ST: { name: "Specialists", color: "#84cc16" },
};

export const playerPosition = (player: Pick<IRosterPlayer, "position">) => player.position?.trim().toUpperCase() || "";
export const positionName = (code: string) => FOOTBALL_POSITIONS[code]?.name ?? (code || "No position");
export const positionColor = (code: string) => FOOTBALL_POSITIONS[code]?.color ?? "#737373";

export const positionGroups = (players: IRosterPlayer[]) => {
  const groups = new Map<string, IRosterPlayer[]>();
  for (const player of players) {
    const position = playerPosition(player);
    const members = groups.get(position);
    if (members) members.push(player);
    else groups.set(position, [player]);
  }
  return groups;
};

export const groupPositions = (positions: Iterable<string>) => {
  const footballOrder = Object.keys(FOOTBALL_POSITIONS);
  const rank = (value: string) => (footballOrder.includes(value) ? footballOrder.indexOf(value) : footballOrder.length);
  return [...positions].sort(
    (left, right) => rank(left) - rank(right) || positionName(left).localeCompare(positionName(right))
  );
};

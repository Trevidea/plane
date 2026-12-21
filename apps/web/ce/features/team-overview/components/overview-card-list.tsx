import { format, parseISO } from "date-fns";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@plane/utils";
import { cardPeekUrl } from "@/components/issues/peek-overview/coaching-card/model";
import type { Card } from "../model";
import { plural } from "../model";
import { Empty, hoverRow, meta } from "./overview-ui";

export function CardList({ cards, base, identifier }: { cards: Card[]; base: string; identifier: string }) {
  if (!cards.length) return <Empty>No cards here yet.</Empty>;
  return (
    <>
      {cards.map((card) => (
        <Link key={card.id} href={cardPeekUrl(base + "/issues", card.id)} className={hoverRow}>
          <span className="font-mono text-[11px] text-custom-text-300">
            {identifier}-{card.sequence_id}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{card.name}</span>
            <span className={cn(meta, "block truncate")}>
              {card.coach}
              {card.target_date && ` · Due ${format(parseISO(card.target_date), "MMM d")}`}
            </span>
          </span>
          <span className={meta}>{plural(card.clip_count, "clip")}</span>
          <ChevronRight size={14} />
        </Link>
      ))}
    </>
  );
}

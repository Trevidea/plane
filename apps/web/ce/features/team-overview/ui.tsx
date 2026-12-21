import type { ReactNode } from "react";
import { formatDistanceToNowStrict, formatDistanceToNow, format, parseISO } from "date-fns";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight, ChevronRight, X } from "lucide-react";
import { Dialog } from "@headlessui/react";
import { cn } from "@plane/utils";
import { cardPeekUrl } from "@/components/issues/peek-overview/coaching-card/model";
import type { Activity, ActivityType, Card, Player } from "./model";
import { activityTypes, isLinked, plural } from "./model";

export const linkStyle = "shrink-0 text-[12px] font-medium text-custom-primary-100 hover:underline";
export const mini =
  "inline-flex min-h-[26px] shrink-0 items-center justify-center gap-1.5 rounded-md border border-custom-border-300 px-2.5 text-[12px] font-medium text-custom-text-200 hover:bg-custom-background-80 disabled:opacity-50";
export const row =
  "flex min-h-[46px] w-full items-center gap-2.5 border-b border-custom-border-100 py-1 text-left text-[13px] last:border-b-0";
export const hoverRow = cn(row, "rounded-md hover:bg-custom-background-80/60");
export const meta = "text-[12px] font-normal text-custom-text-300";
export const success = "text-green-700 [[data-theme^=dark]_&]:text-green-300";
export const warning = "text-amber-700 [[data-theme^=dark]_&]:text-amber-300";
export const surface =
  "min-w-0 rounded-xl border border-custom-border-200 bg-custom-background-100 p-3 [[data-theme^=dark]_&]:bg-custom-background-90 @lg:p-4";
const colors = ["#2f7fd8", "#8b5cf6", "#db511e", "#15803d", "#b45309", "#be185d", "#0e7490"];
export function Initials({ name }: { name: string }) {
  const letters = name
    .trim()
    .split(/\s+/)
    .map((s) => s[0])
    .slice(0, 2)
    .join("");
  const index = Array.from(name).reduce((sum, c) => sum + c.charCodeAt(0), 0) % colors.length;
  return (
    <span
      aria-hidden
      className="grid size-[26px] shrink-0 place-items-center rounded-full text-[11px] font-semibold uppercase text-white"
      style={{ backgroundColor: colors[index] }}
    >
      {letters}
    </span>
  );
}

export function PlayerName({ player }: { player: Player }) {
  return (
    <>
      <Initials name={player.player_name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{player.player_name}</span>
        <span className={cn(meta, "block truncate")}>
          {[
            player.jersey_number && `#${player.jersey_number}`,
            player.position,
            player.class_year &&
              (/^\d{4}$/.test(player.class_year) ? `Class of ${player.class_year}` : player.class_year),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
    </>
  );
}

export function PlayerRow({ player, onClick }: { player: Player; onClick: () => void }) {
  return (
    <button className={hoverRow} onClick={onClick}>
      <PlayerName player={player} />
      <span className={cn("text-[12px]", isLinked(player) ? success : warning)}>
        {isLinked(player) ? "Linked" : player.requested_at ? "Pending" : "Not linked"}
      </span>
      <ChevronRight size={14} />
    </button>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="px-2 py-8 text-center text-[13px] text-custom-text-300">{children}</p>
);

export function Metric({
  icon: Icon,
  title,
  value,
  unit,
  hint,
  color,
  iconColor,
  progress,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  value: ReactNode;
  unit: string;
  hint: string;
  color?: string;
  iconColor: string;
  progress?: number | null;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        surface,
        "group flex flex-col items-start text-left transition-colors hover:border-custom-primary-100/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-custom-primary-100"
      )}
    >
      <span className="flex w-full items-center gap-2">
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-md", iconColor)}>
          <Icon aria-hidden size={15} />
        </span>
        <span className="min-w-0 flex-1 text-[13px] font-medium text-custom-text-200">{title}</span>
        <ArrowRight
          aria-hidden
          size={14}
          className="hidden shrink-0 text-custom-text-300 group-hover:text-custom-primary-100 @md:block"
        />
      </span>
      <span className="mt-2.5 flex flex-wrap items-baseline gap-x-2">
        <strong className={cn("text-[32px] leading-9 tracking-tight tabular-nums", color)}>{value}</strong>
        <span className="text-[13px] font-medium text-custom-text-300 [overflow-wrap:anywhere]">{unit}</span>
      </span>
      <span className={cn(meta, "mt-2")}>{hint}</span>
      {progress != null && (
        <span aria-hidden className="mt-auto block w-full pt-3">
          <span className="block h-1 overflow-hidden rounded-full bg-custom-background-80">
            <span className="block h-full rounded-full bg-custom-primary-100" style={{ width: `${progress}%` }} />
          </span>
        </span>
      )}
    </button>
  );
}

export function Panel({
  icon: Icon,
  title,
  hint,
  action,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  action: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(surface, "flex flex-col", className)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-custom-background-80/50 text-custom-text-200">
            <Icon aria-hidden size={16} />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-5">{title}</h2>
            {hint && <p className={meta}>{hint}</p>}
          </div>
        </div>
        <div className="empty:hidden">{action}</div>
      </div>
      {children}
    </section>
  );
}

export function Bar({
  label,
  color,
  value,
  width,
  onClick,
}: {
  label: string;
  color: string;
  value: string | number;
  width: number;
  onClick: () => void;
}) {
  return (
    <button
      className="grid min-h-8 w-full grid-cols-[minmax(110px,32%)_1fr_24px] items-center gap-2 rounded-md text-left text-[13px] hover:bg-custom-background-80/60"
      onClick={onClick}
    >
      <span className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        {label}
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-custom-background-80">
        <span className="block h-full rounded-full" style={{ backgroundColor: color, width: `${width}%` }} />
      </span>
      <span className="text-right font-semibold tabular-nums">{value}</span>
    </button>
  );
}

export function Drawer({
  title,
  caption,
  children,
  footer,
  close,
}: {
  title: string;
  caption: string;
  children: ReactNode;
  footer?: ReactNode;
  close: () => void;
}) {
  return (
    <Dialog open onClose={close} className="fixed inset-0 z-30">
      <div className="fixed inset-0 bg-black/40" aria-hidden />
      <Dialog.Panel className="roster-surface fixed inset-y-0 right-0 flex w-full max-w-lg flex-col border-l border-custom-border-200 bg-custom-background-100 text-custom-text-100 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-custom-border-200 p-5">
          <div className="min-w-0">
            <p className={meta}>{caption}</p>
            <Dialog.Title className="mt-1 break-words text-lg font-semibold">{title}</Dialog.Title>
          </div>
          <button className="rounded p-1 hover:bg-custom-background-80" onClick={close} aria-label="Close details">
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-custom-border-200 p-4">
            {footer}
          </div>
        )}
      </Dialog.Panel>
    </Dialog>
  );
}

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

export const age = (date: string | number) => formatDistanceToNow(date, { addSuffix: true });
export const shortAge = (date: string | number) =>
  formatDistanceToNowStrict(date)
    .replace(/ months?$/, "mo")
    .replace(/ (\w)\w*/, "$1");

export function ActivityFeed({
  activity,
  filter,
  setFilter,
  base,
  openPlayer,
  expanded = false,
}: {
  activity: Activity[];
  filter: ActivityType;
  setFilter: (value: ActivityType) => void;
  base: string;
  openPlayer: (p: Player) => void;
  expanded?: boolean;
}) {
  const items = activity.filter((item) => filter === "All" || item.type === filter).slice(0, 100);
  return (
    <>
      <div className="mb-1 flex flex-wrap gap-1.5" aria-label="Activity type" role="group">
        {activityTypes.map((type) => (
          <button
            key={type}
            aria-pressed={filter === type}
            onClick={() => setFilter(type)}
            className={cn(
              "h-[26px] rounded-full border border-custom-border-300 px-2.5 text-[12px]",
              filter === type
                ? "bg-custom-text-100 font-semibold text-custom-background-100"
                : "text-custom-text-200 hover:bg-custom-background-80"
            )}
          >
            {type}
          </button>
        ))}
      </div>
      {!items.length && <Empty>No recent {filter === "All" ? "" : filter.toLowerCase()} activity.</Empty>}
      <div className={cn(!expanded && "@7xl:grow @7xl:overflow-y-auto @7xl:[contain:size]")}>
        {items.map(({ actor, action, subject, date, card, player }, i) => {
          const className = cn(hoverRow, !expanded && i >= 8 && "hidden @7xl:flex");
          const content = (
            <>
              <Initials name={actor} />
              <span
                className={cn("min-w-0 flex-1 font-medium", expanded ? "break-words" : "truncate")}
                title={`${actor} ${action} ${subject}`}
              >
                {actor} <span className="font-normal text-custom-text-300">{action}</span> {subject}
              </span>
              <time dateTime={date} title={age(date)} className={meta}>
                {shortAge(date)}
              </time>
            </>
          );
          return card ? (
            <Link className={className} key={i} href={cardPeekUrl(base + "/issues", card.id)}>
              {content}
            </Link>
          ) : (
            <button key={i} className={className} onClick={() => player && openPlayer(player)}>
              {content}
            </button>
          );
        })}
      </div>
    </>
  );
}

import type { ReactNode } from "react";
import { ArrowRight, Check, Pencil, Video } from "lucide-react";
import type { PlayAssignment, PlaybookConfig, PlayDraftContent, PlaySequenceStep } from "@/services/playbook.service";
import { buttonClass } from "./fields";

export type DraftContent = Omit<PlayDraftContent, "sequence"> & { sequence?: PlaySequenceStep[] };

const positionName = (position: string | undefined, config: PlaybookConfig) =>
  config.positions.find(({ id }) => id === position)?.label || position || "Unnamed position";

function Diagram({ url, alt, caption }: { url: string; alt: string; caption?: string }) {
  return (
    <figure className="grid min-w-0 gap-2">
      <div className="grid aspect-video max-h-[30rem] w-full place-items-center overflow-hidden rounded-md border border-custom-border-200 bg-custom-background-90">
        {/* Protected Playbook diagrams use the authenticated API. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={alt} className="h-full min-h-0 w-full object-contain" />
      </div>
      {caption?.trim() && <figcaption className="break-words text-xs text-custom-text-200">{caption}</figcaption>}
    </figure>
  );
}

function Assignments({ rows, config }: { rows: PlayAssignment[]; config: PlaybookConfig }) {
  return (
    <dl className="divide-y divide-custom-border-200">
      {rows.map((row, i) => (
        <div key={i} className="grid gap-1 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
          <dt className="break-words text-sm font-semibold">{positionName(row.position, config)}</dt>
          <dd className="min-w-0 break-words text-sm text-custom-text-200">
            {row.job}
            {row.key_point?.trim() && <p className="mt-1 text-xs text-custom-text-300">{row.key_point}</p>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

type SummaryProps = {
  content: DraftContent;
  config: PlaybookConfig;
  unit?: string;
  diagramUrl?: string;
};

type Section = { title: string; status: string; body?: ReactNode };

export function DraftReview({
  content,
  config,
  unit,
  diagramUrl,
  stepDiagram,
  completed,
  sequenceIncomplete,
  onEdit,
}: SummaryProps & {
  stepDiagram: (id: string) => string | undefined;
  completed: boolean[];
  sequenceIncomplete: boolean;
  onEdit: (step: number) => void;
}) {
  const basics = content.basics;
  const facts = [
    ["Play name", basics?.name],
    ["Unit", unit],
    ["Category", basics?.category],
    ["Call", basics?.call],
    ["Hand signal", basics?.hand_signal],
    ["Entry", basics?.entry],
    ["Labels", basics?.labels?.join(", ")],
  ].filter(([, value]) => value?.trim());
  const assignments = (content.assignments || []).filter((row) => !row.not_in_play && row.job?.trim());
  const sequence = (content.sequence || []).filter((row) => row.text.trim() || stepDiagram(row.id));
  const counters = (content.counters || []).filter((row) => row.if_they?.trim() || row.we?.trim());
  const coaching = (content.coaching_points || []).filter((value) => value.trim());
  const when = (content.use_when || []).filter((value) => value.trim());
  const film = content.film || [];
  const sections: Omit<Section, "status">[] = [
    {
      title: "Basics",
      body: facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-custom-text-200">{label}</dt>
              <dd className="break-words text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      ),
    },
    {
      title: "Diagram",
      body: diagramUrl && (
        <div className="max-w-xl">
          <Diagram url={diagramUrl} alt="Play diagram" caption={content.diagram_caption} />
        </div>
      ),
    },
    { title: "Who does what", body: assignments.length > 0 && <Assignments rows={assignments} config={config} /> },
    {
      title: "Steps and counters",
      body: (sequence.length > 0 || counters.length > 0) && (
        <div className="grid gap-3">
          {sequence.length > 0 && (
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              {sequence.map((row) => {
                const url = stepDiagram(row.id);
                return (
                  <li key={row.id} className="break-words">
                    {row.text.trim() || "Description missing"}
                    {url && (
                      <div className="mt-2 max-w-xs">
                        <Diagram url={url} alt="Sequence step diagram" />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {counters.length > 0 && (
            <ul className="space-y-2 text-sm">
              {counters.map((row, i) => (
                <li key={i} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-2">
                  <span className="break-words">
                    <strong>If they:</strong> {row.if_they?.trim() || "Condition missing"}
                  </span>
                  <ArrowRight aria-hidden="true" size={15} className="mt-0.5 hidden text-custom-text-300 sm:block" />
                  <span className="break-words">
                    <strong>We:</strong> {row.we?.trim() || "Response missing"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ),
    },
    {
      title: "Coaching points",
      body: (coaching.length > 0 || when.length > 0) && (
        <div className="grid gap-2 text-sm">
          {coaching.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">
              {coaching.map((value, i) => (
                <li className="break-words" key={i}>
                  {value}
                </li>
              ))}
            </ul>
          )}
          {when.length > 0 && (
            <>
              <p className="font-medium">Use it when</p>
              <ul className="list-disc space-y-1 pl-5">
                {when.map((value, i) => (
                  <li className="break-words" key={i}>
                    {value}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ),
    },
    {
      title: "Film",
      body: film.length > 0 && (
        <p className="flex items-center gap-2 text-sm">
          <Video size={15} aria-hidden="true" /> {film.length} {film.length === 1 ? "clip" : "clips"} linked
        </p>
      ),
    },
  ];
  return (
    <div aria-label="Play review" className="divide-y divide-custom-border-200 border-b border-custom-border-200">
      {sections.map(({ title, body }, index) => (
        <section key={title} className="grid gap-3 py-4 first:pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-sm font-semibold">{title}</h3>
              <span
                className={`flex items-center gap-1 text-xs ${completed[index] ? "text-custom-primary-100" : "text-custom-text-200"}`}
              >
                {completed[index] && <Check size={13} aria-hidden="true" />}
                {completed[index]
                  ? index < 3
                    ? "Complete"
                    : "Included"
                  : index < 3 || (index === 3 && sequenceIncomplete)
                    ? "Incomplete"
                    : "Skipped"}
              </span>
            </div>
            <button
              type="button"
              aria-label={`Edit ${title}`}
              title={`Edit ${title}`}
              onClick={() => onEdit(index)}
              className={`${buttonClass} w-9 px-0`}
            >
              <Pencil size={15} />
            </button>
          </div>
          {body}
        </section>
      ))}
    </div>
  );
}

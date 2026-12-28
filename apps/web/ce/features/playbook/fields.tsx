import type { ReactNode, Ref } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { PlayAssignment, PlayBasics, PlayCounter, PlaybookConfig } from "@/services/playbook.service";
import type { DraftField } from "./draft-validation";

export const inputClass =
  "playbook-input block w-full min-w-0 rounded border border-custom-border-200 bg-custom-background-100 px-3 py-2 text-sm outline-none focus:border-custom-primary-100 focus-visible:ring-1 focus-visible:ring-custom-primary-100";
export const buttonClass =
  "playbook-button inline-flex min-h-9 items-center justify-center gap-1.5 rounded border border-custom-border-200 px-3 py-1.5 text-sm font-medium hover:bg-custom-background-90 disabled:cursor-not-allowed disabled:opacity-50";
export const primaryClass =
  "playbook-primary inline-flex min-h-9 items-center justify-center gap-1.5 rounded bg-custom-primary-100 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  const optionalSuffix = " (optional)";
  const optional = label.endsWith(optionalSuffix);
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      <span>
        {optional ? label.slice(0, -optionalSuffix.length) : label}
        {optional && <span className="font-normal text-custom-text-200">{optionalSuffix}</span>}
      </span>
      {children}
    </label>
  );
}

export function TextField({
  label,
  value,
  onChange,
  maxLength = 80,
  area = false,
  inputRef,
  draftField,
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  maxLength?: number;
  area?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  draftField?: DraftField;
}) {
  return (
    <Field label={label}>
      {area ? (
        <textarea
          data-playbook-field={draftField}
          className={inputClass}
          value={value || ""}
          rows={2}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          data-playbook-field={draftField}
          ref={inputRef}
          className={inputClass}
          value={value || ""}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`${buttonClass} playbook-remove`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Trash2 size={15} />
    </button>
  );
}

export function AddButton({
  label,
  onClick,
  disabled,
  draftField,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  draftField?: DraftField;
}) {
  return (
    <button
      type="button"
      className={primaryClass}
      disabled={disabled}
      onClick={onClick}
      data-playbook-field={draftField}
    >
      <Plus size={15} />
      {label}
    </button>
  );
}

export function BasicsFields({
  value,
  config,
  onChange,
}: {
  value: PlayBasics;
  config: PlaybookConfig;
  onChange: (value: PlayBasics) => void;
}) {
  const update = (field: keyof PlayBasics, text: string) => onChange({ ...value, [field]: text });
  const categories = config.units.find((unit) => unit.id === value.unit)?.categories || [];
  return (
    <div className="grid gap-4">
      <TextField
        label="Play name"
        draftField="name"
        value={value.name}
        maxLength={255}
        onChange={(text) => update("name", text)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {config.units.length ? (
          <Field label="Unit">
            <select
              data-playbook-field="unit"
              className={inputClass}
              value={value.unit || ""}
              onChange={(e) => onChange({ ...value, unit: e.target.value, category: "" })}
            >
              <option value="">Select a unit</option>
              {config.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.label}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <TextField label="Unit" draftField="unit" value={value.unit} onChange={(text) => update("unit", text)} />
        )}
        {categories.length ? (
          <Field label="Category">
            <select
              data-playbook-field="category"
              className={inputClass}
              value={value.category || ""}
              onChange={(e) => update("category", e.target.value)}
            >
              <option value="">Select a category</option>
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </Field>
        ) : (
          <TextField label="Category (optional)" value={value.category} onChange={(text) => update("category", text)} />
        )}
      </div>
      {config.labels.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Labels (optional)</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {config.labels.map((label) => (
              <label key={label} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={value.labels?.includes(label) ?? false}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      labels: e.target.checked
                        ? [...(value.labels || []), label]
                        : (value.labels || []).filter((item) => item !== label),
                    })
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Call (optional)"
          value={value.call}
          maxLength={240}
          onChange={(text) => update("call", text)}
        />
        <TextField
          label="Hand signal (optional)"
          value={value.hand_signal}
          maxLength={240}
          onChange={(text) => update("hand_signal", text)}
        />
      </div>
      <TextField
        label="Entry (optional)"
        value={value.entry}
        maxLength={500}
        area
        onChange={(text) => update("entry", text)}
      />
    </div>
  );
}

export function AssignmentFields({
  rows,
  config,
  onChange,
}: {
  rows: PlayAssignment[];
  config: PlaybookConfig;
  onChange: (rows: PlayAssignment[]) => void;
}) {
  const update = (index: number, attrs: PlayAssignment) =>
    onChange(rows.map((row, rowIndex) => (index === rowIndex ? { ...row, ...attrs } : row)));
  const fixed = config.positions.length > 0;
  return (
    <div className="grid gap-3">
      {rows.map((row, index) => (
        <div key={fixed ? row.position : index} className="grid gap-3 border-b border-custom-border-200 pb-3">
          {fixed ? (
            <div className="text-sm font-semibold">{config.positions[index]?.label}</div>
          ) : (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <TextField
                  label={`Position ${index + 1}`}
                  draftField={`position-${index}`}
                  value={row.position}
                  onChange={(position) => update(index, { position })}
                />
              </div>
              <RemoveButton
                label={`Remove position ${index + 1}`}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              />
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-playbook-field={`participation-${index}`}
              checked={row.not_in_play ?? false}
              onChange={(e) => update(index, { not_in_play: e.target.checked })}
            />
            Not in this play
          </label>
          {!row.not_in_play && (
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={`Job for ${row.position || `position ${index + 1}`}`}
                draftField={`job-${index}`}
                value={row.job}
                maxLength={500}
                area
                onChange={(job) => update(index, { job })}
              />
              <TextField
                label="Key point (optional)"
                value={row.key_point}
                maxLength={300}
                area
                onChange={(key_point) => update(index, { key_point })}
              />
            </div>
          )}
        </div>
      ))}
      {!fixed && (
        <div>
          <AddButton
            disabled={rows.length >= 40}
            label="Add position"
            draftField="add-position"
            onClick={() => onChange([...rows, {}])}
          />
        </div>
      )}
    </div>
  );
}

export function TextRows({
  label,
  addLabel,
  rows,
  maxLength,
  onChange,
}: {
  label: string;
  addLabel: string;
  rows: string[];
  maxLength: number;
  onChange: (rows: string[]) => void;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      {rows.map((row, i) => (
        <div key={i} className="flex items-end gap-2">
          <div className="flex-1">
            <TextField
              label={`${label} ${i + 1}`}
              value={row}
              maxLength={maxLength}
              onChange={(text) => onChange(rows.map((part, index) => (index === i ? text : part)))}
            />
          </div>
          <RemoveButton
            label={`Remove ${label.toLowerCase()} ${i + 1}`}
            onClick={() => onChange(rows.filter((_, index) => i !== index))}
          />
        </div>
      ))}
      <div>
        <AddButton disabled={rows.length >= 24} label={addLabel} onClick={() => onChange([...rows, ""])} />
      </div>
    </fieldset>
  );
}

export function Counters({ rows, onChange }: { rows: PlayCounter[]; onChange: (rows: PlayCounter[]) => void }) {
  const update = (i: number, patch: PlayCounter) =>
    onChange(rows.map((row, index) => (i === index ? { ...row, ...patch } : row)));
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2 text-sm font-semibold">Options and counters</legend>
      {rows.map((row, i) => (
        <div key={i} className="flex items-end gap-2">
          <div className="grid flex-1 gap-2 sm:grid-cols-2">
            <TextField
              label={`If they… (${i + 1})`}
              draftField={`counter-if-${i}`}
              value={row.if_they}
              maxLength={300}
              onChange={(if_they) => update(i, { if_they })}
            />
            <TextField
              label={`We… (${i + 1})`}
              draftField={`counter-we-${i}`}
              value={row.we}
              maxLength={300}
              onChange={(we) => update(i, { we })}
            />
          </div>
          <RemoveButton
            label={`Remove counter ${i + 1}`}
            onClick={() => onChange(rows.filter((_, index) => index !== i))}
          />
        </div>
      ))}
      <div>
        <AddButton disabled={rows.length >= 24} label="Add counter" onClick={() => onChange([...rows, {}])} />
      </div>
    </fieldset>
  );
}

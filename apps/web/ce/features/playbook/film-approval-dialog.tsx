import { useId, useRef, useState } from "react";
import { isAxiosError } from "axios";
import { Film, ShieldCheck } from "lucide-react";
import { Dialog } from "@headlessui/react";
import { Button, EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { playbookError } from "@/services/playbook.service";
import { inputClass } from "./fields";

export type FilmIdentity = { title: string; thumbnail?: string };

export function FilmThumbnail({ src, className }: { src?: string; className: string }) {
  const [failed, setFailed] = useState<string>();
  return (
    <span
      aria-hidden="true"
      className={`relative grid aspect-video shrink-0 place-items-center overflow-hidden rounded bg-custom-background-80 text-custom-text-300 ${className}`}
    >
      <Film className="size-4" />
      {src && failed !== src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="absolute inset-0 size-full object-cover" onError={() => setFailed(src)} />
      )}
    </span>
  );
}

export function FilmApprovalDialog({
  clip,
  canInclude,
  onClose,
  onApprove,
}: {
  clip: FilmIdentity;
  canInclude: boolean;
  onClose: () => void;
  onApprove: (reference: string) => Promise<void>;
}) {
  const [reference, setReference] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const referenceInput = useRef<HTMLInputElement>(null);
  const confirmInput = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const fieldId = useId();
  const confirmationId = useId();
  const errorId = useId();
  const confirmationErrorId = useId();
  const missingReference = submitted && !reference.trim();
  const missingConfirmation = submitted && !confirmed;

  return (
    <ModalCore
      isOpen
      handleClose={() => {
        if (!inFlight.current) onClose();
      }}
      position={EModalPosition.TOP}
      width={EModalWidth.LG}
      backdropClassName="bg-black/55"
      className="border border-custom-border-400 bg-custom-background-100 shadow-2xl [[data-theme^=dark]_&]:bg-custom-background-80"
    >
      <form
        className="flex min-w-0 flex-col text-custom-text-100"
        noValidate
        aria-busy={saving}
        onSubmit={async (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (inFlight.current) return;
          setSubmitted(true);
          setError("");
          if (!reference.trim() || !confirmed) {
            (!reference.trim() ? referenceInput : confirmInput).current?.focus();
            return;
          }
          inFlight.current = true;
          setSaving(true);
          try {
            await onApprove(reference.trim());
          } catch (failure) {
            setError(failure instanceof Error && !isAxiosError(failure) ? failure.message : playbookError(failure));
          } finally {
            inFlight.current = false;
            setSaving(false);
          }
        }}
      >
        <header className="flex items-center gap-3 border-b border-custom-border-200 px-4 py-4 sm:px-5">
          <ShieldCheck className="size-5 shrink-0 text-custom-primary-100" aria-hidden="true" />
          <Dialog.Title as="h2" className="text-base font-semibold">
            Approve player sharing
          </Dialog.Title>
        </header>
        <div className="space-y-5 px-4 py-4 sm:px-5">
          <div className="flex items-center gap-3 border-b border-custom-border-200 pb-4">
            <FilmThumbnail src={clip.thumbnail} className="w-20 sm:w-24" />
            <Dialog.Description className="min-w-0 break-words text-sm font-semibold">{clip.title}</Dialog.Description>
          </div>
          <fieldset className="min-w-0 space-y-4" disabled={saving}>
            <div className="space-y-1.5">
              <label htmlFor={fieldId} className="block text-sm font-medium">
                Approval reference
              </label>
              <input
                id={fieldId}
                ref={referenceInput}
                className={`${inputClass} min-h-10 ${missingReference ? "border-red-500" : ""}`}
                value={reference}
                maxLength={240}
                required
                placeholder="e.g. Permission record or release ID"
                aria-invalid={missingReference || undefined}
                aria-describedby={missingReference ? errorId : undefined}
                onChange={(event) => setReference(event.target.value)}
              />
              {missingReference && (
                <p id={errorId} className="text-xs text-red-700 [[data-theme^=dark]_&]:text-red-300">
                  Enter an approval reference.
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor={confirmationId}
                className="flex min-h-10 items-start gap-2.5 rounded-md px-1 py-2 text-sm leading-5 hover:bg-custom-background-90"
              >
                <input
                  id={confirmationId}
                  ref={confirmInput}
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 rounded accent-custom-primary-100 focus-visible:ring-2 focus-visible:ring-custom-primary-100"
                  checked={confirmed}
                  required
                  aria-invalid={missingConfirmation || undefined}
                  aria-describedby={missingConfirmation ? confirmationErrorId : undefined}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                <span>I’ve verified that Program players may view this version of the clip.</span>
              </label>
              {missingConfirmation && (
                <p id={confirmationErrorId} className="text-xs text-red-700 [[data-theme^=dark]_&]:text-red-300">
                  Confirm player sharing before approving.
                </p>
              )}
            </div>
          </fieldset>
          {!canInclude && <p className="text-xs text-custom-text-200">This assignment has reached its clip limit.</p>}
          {error && (
            <p role="alert" className="break-words text-sm text-red-700 [[data-theme^=dark]_&]:text-red-300">
              {error}
            </p>
          )}
        </div>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-custom-border-200 px-4 py-3 sm:px-5">
          <Button
            type="button"
            variant="neutral-primary"
            size="md"
            className="min-h-11 sm:min-h-9"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" className="min-h-11 sm:min-h-9" disabled={saving}>
            {saving ? "Approving…" : canInclude ? "Approve and include" : "Approve sharing"}
          </Button>
        </footer>
      </form>
    </ModalCore>
  );
}

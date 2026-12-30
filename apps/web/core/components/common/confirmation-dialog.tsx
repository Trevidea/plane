import { Dialog } from "@headlessui/react";
import { Button, EModalPosition, EModalWidth, ModalCore } from "@plane/ui";

export type Confirmation = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
};

export function ConfirmationDialog({
  confirmation,
  onClose,
}: {
  confirmation: Confirmation | null;
  onClose: () => void;
}) {
  if (!confirmation) return null;

  return (
    <ModalCore
      isOpen
      handleClose={onClose}
      position={EModalPosition.TOP}
      width={EModalWidth.LG}
      backdropClassName="bg-black/60 backdrop-blur-[2px]"
      className="border border-custom-border-400 bg-custom-background-100 shadow-2xl [[data-theme^=dark]_&]:bg-custom-background-80"
    >
      <div className="min-w-0 space-y-4 break-words p-5 text-custom-text-100">
        <Dialog.Title as="h2" className="text-lg font-semibold">
          {confirmation.title}
        </Dialog.Title>
        <Dialog.Description className="text-sm leading-6">{confirmation.description}</Dialog.Description>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="neutral-primary" size="md" onClick={onClose}>
            {confirmation.cancelLabel ?? "Cancel"}
          </Button>
          <Button
            type="button"
            variant="danger"
            size="md"
            onClick={() => {
              onClose();
              confirmation.onConfirm();
            }}
          >
            {confirmation.confirmLabel}
          </Button>
        </div>
      </div>
    </ModalCore>
  );
}

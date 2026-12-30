import { useEffect, useRef, useState } from "react";
import { ConfirmationDialog } from "@/components/common/confirmation-dialog";

export function useNavigationConfirmation(
  active: boolean,
  description = "Your changes are still saving and may be lost.",
  onLeave?: () => void
) {
  const [destination, setDestination] = useState<HTMLAnchorElement | null>(null);
  const replaying = useRef(false);

  useEffect(() => {
    if (!active) return;
    const intercept = (event: MouseEvent) => {
      if (
        replaying.current ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;
      const url = new URL(anchor.href, location.href);
      if (url.protocol !== "https:" && url.protocol !== "http:") return;
      if (url.origin === location.origin && url.pathname === location.pathname && url.search === location.search)
        return;

      event.preventDefault();
      event.stopPropagation();
      setDestination(anchor);
    };

    window.addEventListener("click", intercept, true);
    return () => window.removeEventListener("click", intercept, true);
  }, [active]);

  return (
    <ConfirmationDialog
      confirmation={
        destination && {
          title: "Leave this page?",
          description,
          confirmLabel: "Leave page",
          cancelLabel: "Stay here",
          onConfirm: () => {
            if (!destination.isConnected) return;
            replaying.current = true;
            try {
              destination.click();
              onLeave?.();
            } finally {
              replaying.current = false;
            }
          },
        }
      }
      onClose={() => setDestination(null)}
    />
  );
}

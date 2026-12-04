"use client";

import { useEffect, useState } from "react";
import { isAxiosError } from "axios";
import { QRCodeSVG } from "qrcode.react";
import useSWR from "swr";
import { Ban, Copy, Globe, Info, Maximize2, Minimize2, QrCode, RefreshCw, X } from "lucide-react";
import { Dialog } from "@headlessui/react";
import { AlertModalCore, Button, EModalWidth, Input, ModalCore } from "@plane/ui";
import { useUser } from "@/hooks/store/user";
import { RosterService } from "@/services/roster.service";

const service = new RosterService();

const formatCountdown = (seconds: number) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  const clock = [minutes, seconds % 60].map((value) => String(value).padStart(2, "0")).join(":");
  return [days ? `${days}d` : "", days || hours ? `${hours}h` : "", clock].filter(Boolean).join(" ");
};

const useRosterRegistration = (workspaceSlug: string, projectId: string) => {
  const { data: user } = useUser();
  return useSWR(
    user?.id && workspaceSlug && projectId ? ["roster-registration", user.id, workspaceSlug, projectId] : null,
    () => service.getRegistration(workspaceSlug, projectId),
    { shouldRetryOnError: false }
  );
};

export const RegistrationQRModal = ({
  workspaceSlug,
  projectId,
  onClose,
}: {
  workspaceSlug: string;
  projectId: string;
  onClose: () => void;
}) => {
  const { data: session, error: loadError, mutate: updateSession } = useRosterRegistration(workspaceSlug, projectId);
  const [isUpdating, setIsUpdating] = useState(false);
  const [actionError, setError] = useState("");
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    close: boolean;
    session: NonNullable<typeof session>;
  } | null>(null);
  const [now, setNow] = useState(Date.now);
  const isLoading = !loadError && session === undefined;
  const error = actionError || (loadError ? "Unable to load registration. Close this window and try again." : "");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remaining = session ? Math.max(0, Math.ceil((Date.parse(session.expires_at) - now) / 1000)) : 0;
  const active = Boolean(!loadError && session && remaining > 0);
  const isExpanded = active && expanded;
  const teamCode = session?.short_code;
  const pendingAction =
    active &&
    confirmation &&
    session?.url === confirmation.session.url &&
    session?.version === confirmation.session.version
      ? confirmation
      : null;
  const updateRegistration = async (close: boolean) => {
    setIsUpdating(true);
    setError("");
    setCopied(null);
    try {
      await updateSession(
        async () => {
          if (close) {
            await service.closeRegistration(workspaceSlug, projectId, session?.version);
            return null;
          }
          return service.generateRegistration(workspaceSlug, projectId, active ? session?.version : "none");
        },
        { revalidate: false }
      );
      setNow(Date.now());
      if (close || !active) setExpanded(false);
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 412) {
        try {
          await updateSession(() => service.getRegistration(workspaceSlug, projectId), { revalidate: false });
          setNow(Date.now());
          setError("Registration changed in another window. Review the current invitation before updating it.");
        } catch {
          setError("Registration changed. Close and reopen this window before updating it.");
        }
      } else {
        setError("Unable to update registration. Check your roster and workspace permissions, then try again.");
      }
    } finally {
      setConfirmation(null);
      setIsUpdating(false);
    }
  };
  const copy = async (kind: "code" | "link", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      setError("");
    } catch {
      setCopied(null);
      setError("Copy is unavailable. Select and copy the text.");
    }
  };
  let server = "";
  try {
    if (session) server = new URL(session.url).host;
  } catch {
    /* Keep invalid links visible for support. */
  }
  const expiry = session
    ? new Date(session.expires_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "";
  const programDetails = session && (
    <div data-support-private className="min-w-0 space-y-0.5 break-words">
      {!isExpanded && <p className="text-xs text-custom-text-300">Program</p>}
      <p className="text-sm font-semibold text-custom-text-100">{session.program_name}</p>
      <p className="text-xs text-custom-text-300">{session.workspace_name}</p>
    </div>
  );
  const registrationStatus = (
    <div className={isExpanded ? "space-y-0.5 text-xs sm:text-right" : "space-y-1 text-xs"}>
      {isExpanded && <p className="font-medium text-custom-primary-100">Registration open</p>}
      <p className="text-custom-text-300">Expires {expiry}</p>
      {!isExpanded && (
        <p className="font-medium tabular-nums text-custom-primary-100">
          <span>Registration open</span> · {formatCountdown(remaining)} remaining
        </p>
      )}
    </div>
  );
  const shareCardClass = isExpanded ? "rounded-lg border border-custom-border-200 bg-custom-background-90 p-3" : "";
  const closeRegistrationButton = (
    <Button
      variant="neutral-primary"
      size="sm"
      prependIcon={<Ban />}
      disabled={isUpdating}
      onClick={() => session && setConfirmation({ close: true, session })}
    >
      Close registration
    </Button>
  );
  const replaceRegistrationButton = (
    <Button
      variant="neutral-primary"
      size="sm"
      prependIcon={<RefreshCw />}
      disabled={isUpdating}
      onClick={() => session && setConfirmation({ close: false, session })}
    >
      {isExpanded ? "Replace invite" : "Replace QR"}
    </Button>
  );
  return (
    <ModalCore
      isOpen
      handleClose={() => {
        if (isUpdating || pendingAction) return;
        if (isExpanded) setExpanded(false);
        else onClose();
      }}
      width={EModalWidth.XXL}
    >
      <div className="flex items-start justify-between gap-4 border-b border-custom-border-200 px-5 py-4">
        <div>
          <Dialog.Title className="text-base font-semibold text-custom-text-100">
            {isExpanded ? "Invite players" : "Team join code"}
          </Dialog.Title>
          <p className="mt-1 text-xs leading-5 text-custom-text-300">
            {isExpanded
              ? "Let players send a request to join this program."
              : "Share the QR, team code, or join link so players can request to join this program."}
          </p>
        </div>
        <Button
          unstyled
          type="button"
          disabled={isUpdating}
          aria-label="Close invite window"
          onClick={onClose}
          className="rounded p-1 text-custom-text-300 hover:bg-custom-background-80"
        >
          <X className="size-4" />
        </Button>
      </div>
      <div className="space-y-5 p-5">
        {isLoading && (
          <p role="status" className="text-xs text-custom-text-300">
            Loading registration…
          </p>
        )}
        {active && session ? (
          <>
            {isExpanded && (
              <div className="flex flex-wrap items-start justify-between gap-2">
                {programDetails}
                {registrationStatus}
              </div>
            )}
            <div
              className={
                isExpanded ? "grid items-start gap-3" : "grid items-start gap-5 sm:grid-cols-[180px_minmax(0,1fr)]"
              }
            >
              <div
                className={
                  isExpanded
                    ? "flex min-w-0 flex-col items-center gap-2 rounded-lg border border-custom-border-200 bg-custom-background-90 p-3"
                    : "min-w-0"
                }
              >
                {isExpanded && <p className="text-sm font-medium text-custom-text-100">Scan to join</p>}
                <div data-support-private className="mx-auto w-fit max-w-full overflow-hidden rounded-md bg-white">
                  <QRCodeSVG
                    value={session.url}
                    size={isExpanded ? 288 : 180}
                    className="block h-auto max-w-full"
                    marginSize={4}
                    role="img"
                    title="Scan team registration QR"
                  />
                </div>
                {isExpanded && (
                  <Button
                    variant="neutral-primary"
                    size="sm"
                    prependIcon={<Minimize2 />}
                    onClick={() => setExpanded(false)}
                  >
                    Shrink QR
                  </Button>
                )}
              </div>
              <div className={isExpanded ? "min-w-0 space-y-3" : "min-w-0 space-y-4"}>
                {!isExpanded && programDetails}
                {teamCode && (
                  <div className={shareCardClass}>
                    <p className="text-xs font-medium text-custom-text-300">
                      {isExpanded ? "Team code" : "Short code"}
                    </p>
                    <div className={`mt-1.5 flex flex-wrap items-center gap-2 ${isExpanded ? "justify-between" : ""}`}>
                      <code
                        data-support-private
                        className={
                          isExpanded
                            ? "select-all text-lg font-semibold text-custom-text-100"
                            : "select-all rounded bg-custom-background-90 px-2 py-1 text-sm font-semibold text-custom-text-100"
                        }
                      >
                        {teamCode}
                      </code>
                      <Button
                        variant="neutral-primary"
                        size="sm"
                        prependIcon={<Copy />}
                        disabled={isUpdating}
                        onClick={() => void copy("code", teamCode)}
                      >
                        <span aria-live="polite">{copied === "code" ? "Code copied" : "Copy code"}</span>
                      </Button>
                    </div>
                  </div>
                )}
                <div className={shareCardClass}>
                  <label htmlFor="roster-registration-link" className="text-xs font-medium text-custom-text-300">
                    Join link
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <Input
                      id="roster-registration-link"
                      data-support-private
                      readOnly
                      value={session.url}
                      className="min-w-0 flex-1 border-custom-border-200 bg-custom-background-90 text-xs"
                    />
                    <Button
                      variant="neutral-primary"
                      size="sm"
                      prependIcon={<Copy />}
                      disabled={isUpdating}
                      aria-label={copied === "link" ? "Link copied" : "Copy link"}
                      onClick={() => void copy("link", session.url)}
                    >
                      <span aria-live="polite">
                        {copied === "link"
                          ? isExpanded
                            ? "Link copied"
                            : "Copied"
                          : isExpanded
                            ? "Copy link"
                            : "Copy"}
                      </span>
                    </Button>
                  </div>
                </div>
                {server && isExpanded && (
                  <p className="break-words text-xs text-custom-text-300">
                    School server{" "}
                    <span data-support-private className="font-medium text-custom-text-200">
                      {server}
                    </span>
                  </p>
                )}
                {server && !isExpanded && (
                  <div className="flex items-start gap-2 text-xs text-custom-text-300">
                    <Globe aria-hidden="true" className="size-3.5 shrink-0" />
                    <div className="min-w-0 space-y-0.5 break-words">
                      <p data-support-private className="font-medium text-custom-text-200">
                        {server}
                      </p>
                      <p>School server</p>
                    </div>
                  </div>
                )}
                {!isExpanded && registrationStatus}
              </div>
            </div>
            {isExpanded ? (
              <p className="text-xs leading-5 text-custom-text-300">
                In the Player app, select the school server and tap{" "}
                <strong className="font-medium text-custom-text-200">Scan team QR</strong> to scan or enter the team
                code.
              </p>
            ) : (
              <div className="flex items-start gap-2 rounded-lg border border-custom-border-200 bg-custom-background-90 p-3 text-xs leading-5 text-custom-text-300">
                <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-custom-primary-100" />
                <p>
                  Share the link by email or team chat. In the Player app, select the school server and tap{" "}
                  <strong className="font-medium text-custom-text-200">Scan team QR</strong> to scan or enter the short
                  code. A coach approves requests before players gain access.
                </p>
              </div>
            )}
          </>
        ) : (
          !isLoading &&
          !loadError && (
            <div
              role="status"
              className="flex flex-col items-center rounded-lg border border-dashed border-custom-border-300 px-3 py-8 text-center"
            >
              <QrCode className="mb-3 size-8 text-custom-text-400" />
              <p className="text-sm font-medium text-custom-text-200">
                <span>{session ? "The team invite expired." : "Registration is closed."}</span> Generate a QR to let
                players join.
              </p>
              <p className="mt-2 text-xs text-custom-text-300">The QR, team code, and join link expire together.</p>
            </div>
          )
        )}
        {error && (
          <p role="alert" className="text-xs text-red-500">
            {error}
          </p>
        )}
        {!isLoading && !loadError && (
          <p className="text-xs leading-5 text-custom-text-300">
            {isExpanded
              ? "Done keeps registration open. Replacing the invite or closing registration disables the current QR, code and link."
              : "Closing this window keeps any active registration open. Replacing the invite or closing registration disables the current QR, team code, and join link."}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-custom-border-200 px-5 py-3">
        {active && (
          <div className="flex flex-wrap gap-2">
            {isExpanded ? replaceRegistrationButton : closeRegistrationButton}
            {isExpanded ? closeRegistrationButton : replaceRegistrationButton}
          </div>
        )}
        {active && !isExpanded && (
          <Button
            variant="neutral-primary"
            size="sm"
            className="sm:mx-auto"
            prependIcon={<Maximize2 />}
            disabled={isUpdating}
            onClick={() => setExpanded(true)}
          >
            Show full screen
          </Button>
        )}
        {!active && !isLoading && !loadError && (
          <Button
            variant="neutral-primary"
            size="sm"
            prependIcon={<QrCode />}
            disabled={isUpdating}
            onClick={() => void updateRegistration(false)}
          >
            Generate QR
          </Button>
        )}
        <Button variant="primary" size="sm" className="ml-auto" disabled={isUpdating} onClick={onClose}>
          Done
        </Button>
      </div>
      <AlertModalCore
        isOpen={Boolean(pendingAction)}
        isSubmitting={isUpdating}
        handleClose={() => {
          if (!isUpdating) setConfirmation(null);
        }}
        handleSubmit={() => {
          if (pendingAction && !isUpdating) void updateRegistration(pendingAction.close);
        }}
        width={EModalWidth.SM}
        hideIcon
        variant={confirmation?.close ? "danger" : "primary"}
        title={confirmation?.close ? "Close registration?" : "Replace this QR?"}
        content={
          <>
            {confirmation?.close ? "The QR" : "The current QR"},{" "}
            {confirmation?.session.short_code ? (
              <>
                code{" "}
                <code data-support-private className="font-semibold text-custom-text-100">
                  {confirmation.session.short_code}
                </code>
              </>
            ) : (
              "team code"
            )}{" "}
            and link stop working right away.{" "}
            {confirmation?.close
              ? "Players can’t send new requests until you generate a new QR. Requests already sent stay in Join requests."
              : "Anyone who already sent a request stays in Join requests."}
          </>
        }
        primaryButtonText={
          confirmation?.close
            ? { default: "Close registration", loading: "Closing…" }
            : { default: "Replace QR", loading: "Replacing…" }
        }
      />
    </ModalCore>
  );
};

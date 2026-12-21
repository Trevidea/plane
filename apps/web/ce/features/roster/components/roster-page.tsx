"use client";

import { useCallback, useEffect, useState } from "react";
import { observer } from "mobx-react";
import { Pause, Play, Trash2, X } from "lucide-react";
import { AlertModalCore, Button } from "@plane/ui";
import { PageHead } from "@/components/core/page-title";
import { useRoster } from "../store/roster-context";
import { RosterEmptyState } from "./roster-empty-state";
import { RosterEventLog } from "./roster-event-log";
import { RosterJoinRequests } from "./roster-join-requests";
import { RosterTable } from "./roster-list";
import { AddPlayerModal, DeleteAccountModal, DeletePlayerModal, ImportRosterModal } from "./roster-modals";
import { RosterPlayerDetails } from "./roster-player-details";

type RosterPageProps = { openJoinRequests?: boolean; initialPlayerId?: string | null };

const ProgramRosterPage = observer(({ openJoinRequests = false, initialPlayerId = null }: RosterPageProps) => {
  const {
    allPlayers,
    players,
    groupedRoster,
    isLoading,
    rosterTab,
    setRosterTab,
    canManage,
    selectedPlayerIds,
    selectedPlayers,
    setSelectedPlayerStatus,
    clearSelectedPlayers,
    isBulkDeleteModalOpen,
    openBulkDeleteModal,
    closeBulkDeleteModal,
    deleteSelectedPlayers,
    isSubmitting,
  } = useRoster();
  const [detailId, setDetailId] = useState<string | null>(null);
  useEffect(() => {
    if (openJoinRequests && canManage) setRosterTab("requests");
  }, [openJoinRequests, canManage, setRosterTab]);
  const closeDetails = useCallback(() => setDetailId(null), []);
  const detailPlayer = allPlayers.find((player) => player.id === detailId);
  useEffect(() => setDetailId(rosterTab === "all" ? initialPlayerId : null), [rosterTab, initialPlayerId]);
  const showEmptyState = !isLoading && allPlayers.length === 0;
  const showEventLog = rosterTab === "events" && canManage;

  return (
    <>
      <PageHead title="Roster" />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col">
          {showEventLog ? (
            <RosterEventLog />
          ) : rosterTab === "requests" && canManage ? (
            <RosterJoinRequests />
          ) : showEmptyState ? (
            <RosterEmptyState />
          ) : (
            <RosterTable
              players={players}
              groupedRoster={groupedRoster}
              isLoading={isLoading}
              onSelectPlayer={canManage ? (player) => setDetailId(player.id) : undefined}
            />
          )}
        </div>
        {rosterTab === "inactive" && !showEmptyState && (
          <p className="shrink-0 border-t border-custom-border-200 px-6 py-3 text-xs leading-5 text-custom-text-400">
            Inactive players keep their assigned cards. They can be made active again from their player details.
          </p>
        )}
        {canManage && selectedPlayerIds.length > 0 && (
          <div className="absolute bottom-5 left-1/2 z-20 flex max-w-[95%] -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-lg border border-custom-border-300 bg-custom-background-100 p-2 pl-4 shadow-custom-shadow-md">
            <span className="text-xs text-custom-text-200">{selectedPlayerIds.length} selected</span>
            {rosterTab !== "requests" && (
              <Button
                variant="neutral-primary"
                size="sm"
                prependIcon={rosterTab === "inactive" ? <Play /> : <Pause />}
                aria-label={rosterTab === "inactive" ? "Make selected players active" : "Set selected players inactive"}
                disabled={
                  isSubmitting ||
                  selectedPlayers.some(
                    (player) => player.status === "pending" || player.registration_status === "pending"
                  )
                }
                onClick={() => void setSelectedPlayerStatus(rosterTab === "inactive" ? "active" : "inactive")}
              >
                {rosterTab === "inactive" ? "Make active" : "Set inactive"}
              </Button>
            )}
            <Button
              variant="neutral-primary"
              size="sm"
              prependIcon={<Trash2 />}
              onClick={openBulkDeleteModal}
              disabled={isSubmitting}
            >
              Remove from roster
            </Button>
            <Button
              unstyled
              aria-label="Clear selected players"
              onClick={clearSelectedPlayers}
              className="p-1 text-custom-text-300"
            >
              <X className="size-4" />
            </Button>
          </div>
        )}
        {canManage && detailPlayer && <RosterPlayerDetails player={detailPlayer} onClose={closeDetails} />}
        <AddPlayerModal onViewPlayer={setDetailId} />
        <DeletePlayerModal />
        <DeleteAccountModal />
        <ImportRosterModal />
        <AlertModalCore
          isOpen={isBulkDeleteModalOpen}
          title="Remove selected players"
          primaryButtonText={{ default: "Remove from roster", loading: "Removing" }}
          isSubmitting={isSubmitting}
          handleClose={() => {
            if (!isSubmitting) closeBulkDeleteModal();
          }}
          handleSubmit={() => void deleteSelectedPlayers()}
          content={`Remove ${selectedPlayerIds.length} players from this program? Their accounts and historical coaching cards remain. They will lose access to team film and playlists.`}
        />
      </div>
    </>
  );
});

export default ProgramRosterPage;

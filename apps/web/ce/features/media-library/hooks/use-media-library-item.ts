"use client";

import { useEffect, useMemo, useState } from "react";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserReadOnly } from "@/hooks/use-user-readonly";
import { MediaLibraryService } from "@/services/media-library.service";
import type { TMediaItem } from "../types/media-library.types";
import { mapArtifactsToMediaItems } from "../utils/media-items";

export const useMediaLibraryItem = (
  workspaceSlug?: string,
  projectId?: string,
  mediaId?: string,
  refreshKey?: string | number,
  sourcePackageId?: string
) => {
  const [item, setItem] = useState<TMediaItem | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const mediaLibraryService = useMemo(() => new MediaLibraryService(), []);
  const { currentWorkspace } = useWorkspace();
  const readOnly = useUserReadOnly(workspaceSlug, projectId);
  const normalizedId = useMemo(() => {
    if (!mediaId) return "";
    try {
      return decodeURIComponent(mediaId);
    } catch {
      return mediaId;
    }
  }, [mediaId]);

  useEffect(() => {
    if (!workspaceSlug || !projectId || !normalizedId) return;
    let isMounted = true;
    setIsLoading(true);
    setItem(null);

    const load = async () => {
      try {
        const manifest = sourcePackageId
          ? null
          : await mediaLibraryService.ensureProjectLibrary(workspaceSlug, projectId, undefined, readOnly);
        const packageId = sourcePackageId || (typeof manifest?.id === "string" ? manifest.id : null);
        const metadataMap =
          manifest && typeof manifest === "object" && manifest.metadata && typeof manifest.metadata === "object"
            ? (manifest.metadata as Record<string, Record<string, unknown>>)
            : undefined;
        if (!packageId) {
          if (isMounted) setItem(null);
          return;
        }
        const artifacts = await mediaLibraryService.getArtifactDetail(
          workspaceSlug,
          projectId,
          packageId,
          normalizedId
        );
        const mappedItems = mapArtifactsToMediaItems(Array.isArray(artifacts) ? artifacts : [], {
          workspaceSlug,
          projectId,
          packageId,
          metadata: metadataMap,
          dateFormat: currentWorkspace?.date_format,
          groupBatches: false,
        });
        const resolved = mappedItems.find((entry) => entry.id === normalizedId) ?? null;
        if (isMounted) setItem(resolved);
      } catch {
        if (isMounted) setItem(null);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    void load();

    return () => {
      isMounted = false;
    };
  }, [
    readOnly,
    currentWorkspace?.date_format,
    mediaLibraryService,
    normalizedId,
    projectId,
    refreshKey,
    sourcePackageId,
    workspaceSlug,
  ]);

  return { item, isLoading };
};

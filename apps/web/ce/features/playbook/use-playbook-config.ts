import useSWR from "swr";
import type { ProgramAddress } from "@/services/playbook.service";
import { playbookConfigKey, playbookService } from "@/services/playbook.service";

export const usePlaybookConfig = (address: ProgramAddress, enabled = true) =>
  useSWR(enabled ? playbookConfigKey(address) : null, () => playbookService.config(address), {
    shouldRetryOnError: false,
  });

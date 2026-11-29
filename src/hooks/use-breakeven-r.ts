"use client";

import { useMemo } from "react";
import { usePreferences } from "@/components/providers/preferences-provider";
import { DEFAULT_PLAYBOOK, sanitizePlaybook } from "@/lib/playbook/config";

/** The user's break-even threshold (Playbook "Break-even below |R|"), shared by every statistic (ADR 0023). */
export function useBreakevenR(): number {
  const { preferences } = usePreferences();
  return useMemo(() => (preferences.playbook ? sanitizePlaybook(preferences.playbook) : DEFAULT_PLAYBOOK).breakevenR, [preferences.playbook]);
}

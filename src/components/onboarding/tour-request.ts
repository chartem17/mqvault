"use client";

import { useSyncExternalStore } from "react";

/**
 * "Take the tour again" from Settings: a request that survives the client-side navigation to Home,
 * where the tour lives in the workspace shell.
 */
let requested = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

export function requestTour() { requested = true; emit(); }
export function endTourRequest() { if (requested) { requested = false; emit(); } }
export function useTourRequested(): boolean {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => listeners.delete(listener); },
    () => requested,
    () => false,
  );
}

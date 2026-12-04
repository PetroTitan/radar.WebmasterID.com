"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import {
  DEFAULT_CONSENT,
  clearConsent,
  readConsent,
  writeConsent,
  STORAGE_KEY,
  hasGlobalOptOutSignal,
  type ConsentState,
} from "@/lib/consent";

interface ConsentContextValue {
  readonly state: ConsentState;
  /** Grant analytics. Marks consent as decided. */
  readonly acceptAnalytics: () => void;
  /** Reject analytics. Marks consent as decided. */
  readonly rejectAnalytics: () => void;
  /** Clear the persisted decision; returns the banner to the
   *  undecided state. */
  readonly resetConsent: () => void;
}

const ConsentContext = createContext<ConsentContextValue | null>(null);

/**
 * Provides consent state to the consent banner and any consent-
 * gated downstream components (notably the WebmasterID tracker).
 *
 * Lives in the root layout so consent is a global concern. Reads
 * persisted state on mount; emits a `radar:consent-changed`
 * window event after every decision so non-React subscribers
 * could observe it if needed.
 */
export function ConsentProvider({ children }: { readonly children: ReactNode }) {
  const [state, setState] = useState<ConsentState>(DEFAULT_CONSENT);

  const apply = useCallback((next: ConsentState) => {
    if (hasGlobalOptOutSignal()) next = { ...next, grants: { necessary: true, analytics: false } };
    const granted = next.decided && next.grants.analytics;
    const tags = document.querySelectorAll<HTMLScriptElement>('script[data-wmid="wm_vodmq44les0n0q40"]');
    for (const tag of tags) {
      tag.dataset.wmidAnalytics = granted ? "on" : "off";
      tag.dataset.wmidEngagement = granted ? "on" : "off";
    }
    document.dispatchEvent(new CustomEvent("webmasterid:engagement-consent", { detail: { siteId: "wm_vodmq44les0n0q40", granted } }));
    if (!granted) {
      try { localStorage.removeItem("wmid:av:v1"); } catch { /* blocked storage */ }
      for (const key of ["wmid:as:v1", "wmid:as:last:v1", "wmid_pending_conversions_v1"]) {
        try { sessionStorage.removeItem(key); } catch { /* blocked storage */ }
      }
      if (tags.length) window.location.reload();
    }
    setState(next);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("radar:consent-changed", { detail: next }),
      );
    }
  }, []);

  useEffect(() => {
    apply(readConsent());
    const sync = (event: StorageEvent) => { if (event.key === STORAGE_KEY || event.key === null) apply(readConsent()); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [apply]);

  const acceptAnalytics = useCallback(() => {
    apply(writeConsent(true));
  }, [apply]);

  const rejectAnalytics = useCallback(() => {
    apply(writeConsent(false));
  }, [apply]);

  const resetConsent = useCallback(() => {
    apply(clearConsent());
  }, [apply]);

  const value = useMemo<ConsentContextValue>(
    () => ({ state, acceptAnalytics, rejectAnalytics, resetConsent }),
    [state, acceptAnalytics, rejectAnalytics, resetConsent],
  );

  return (
    <ConsentContext.Provider value={value}>{children}</ConsentContext.Provider>
  );
}

/** Read the consent state from anywhere inside ConsentProvider. */
export function useConsent(): ConsentContextValue {
  const ctx = useContext(ConsentContext);
  if (!ctx) {
    throw new Error("useConsent must be used inside <ConsentProvider>.");
  }
  return ctx;
}

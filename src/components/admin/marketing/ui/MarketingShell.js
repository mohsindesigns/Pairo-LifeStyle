"use client";

// Chrome shared by every /admin/marketing screen (rendered by src/app/admin/marketing/layout.js):
//  - loads the marketing settings once and shares them through MarketingSettingsContext;
//  - (the sandbox / no-SMTP notice is rendered under each screen's title by MkPage → ShellNotices);
//  - the tick poller: POST /api/admin/marketing/tick every 20 s while the tab is visible, one call at a
//    time, silent on errors. Each result is re-broadcast as a window "mk:tick" CustomEvent (detail = the
//    JSON the tick returned plus `didWork: true` when it sent, failed, skipped or started anything) so
//    screens can refresh live progress without polling on their own:
//      window.addEventListener("mk:tick", (e) => { if (e.detail.didWork) reload(); });

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./index";
import { MarketingSettingsContext, normalizeSettingsResponse } from "./context";

const TICK_MS = 20000;

/** true when a tick result shows any delivery or engine activity worth refreshing a screen for. */
export function tickDidWork(d) {
  if (!d || typeof d !== "object" || d.skipped) return false;
  const n = (v) => Number(v) > 0;
  const q = (x) => x && (n(x.claimed) || n(x.sent) || n(x.failed) || n(x.skipped) || n(x.campaignsCompleted) || n(x.campaignSkipped));
  if (q(d.queue) || q(d.queueAfterAutomations)) return true;
  if (d.scheduled && n(d.scheduled.started)) return true;
  const a = d.automations;
  if (a && typeof a === "object") return Object.values(a).some((v) => typeof v === "number" && v > 0);
  return false;
}
const FIRST_TICK_MS = 2500;

function useTickPoller() {
  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let timer = null;
    let lastRun = 0;
    let controller = null;

    const schedule = (ms) => {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(run, ms);
    };

    async function run() {
      if (stopped || inFlight) return;
      if (document.visibilityState !== "visible") return; // resumed by visibilitychange
      inFlight = true;
      lastRun = Date.now();
      controller = new AbortController();
      const abortTimer = setTimeout(() => controller?.abort(), 60000);
      try {
        const res = await fetch("/api/admin/marketing/tick", {
          method: "POST",
          headers: { Accept: "application/json" },
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (res.status === 401 || res.status === 403) {
          stopped = true; // not allowed to run it: stop quietly instead of retrying forever
          return;
        }
        if (res.ok) {
          const data = await res.json().catch(() => null);
          window.dispatchEvent(new CustomEvent("mk:tick", { detail: { ...(data || {}), didWork: tickDidWork(data) } }));
        }
      } catch {
        // silent: the next tick retries
      } finally {
        clearTimeout(abortTimer);
        controller = null;
        inFlight = false;
        schedule(TICK_MS);
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        const since = Date.now() - lastRun;
        schedule(since >= TICK_MS ? 300 : TICK_MS - since);
      } else {
        clearTimeout(timer);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    schedule(FIRST_TICK_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
}

export default function MarketingShell({ children }) {
  const [state, setState] = useState({ settings: null, smtp: null, blockers: [], loading: true, error: null });
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const reload = useCallback(async () => {
    try {
      const data = await api("/api/admin/marketing/settings");
      const next = normalizeSettingsResponse(data, stateRef.current);
      setState({ ...next, loading: false, error: null });
      return next;
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.message }));
      return null;
    }
  }, []);

  const apply = useCallback((data) => {
    setState((s) => ({ ...normalizeSettingsResponse(data, s), loading: false, error: null }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    api("/api/admin/marketing/settings")
      .then((data) => {
        if (!cancelled) setState((s) => ({ ...normalizeSettingsResponse(data, s), loading: false, error: null }));
      })
      .catch((err) => {
        if (!cancelled) setState((s) => ({ ...s, loading: false, error: err.message }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useTickPoller();

  const value = useMemo(() => ({ ...state, reload, apply }), [state, reload, apply]);

  return (
    <MarketingSettingsContext.Provider value={value}>
      <div className="mk-root">

        {children}
      </div>
    </MarketingSettingsContext.Provider>
  );
}

"use client";

// Marketing settings shared across the admin Marketing area. MarketingShell (rendered by
// src/app/admin/marketing/layout.js) loads GET /api/admin/marketing/settings once and provides it here,
// so the sandbox banner, the settings page and any screen that needs to know the delivery mode stay in
// sync without each fetching on its own. Outside the shell the hook returns a harmless empty value.

import { createContext, useContext } from "react";

export const MarketingSettingsContext = createContext(null);

const EMPTY = Object.freeze({
  settings: null,
  smtp: null,
  blockers: [],
  loading: false,
  error: null,
  reload: async () => null,
  apply: () => {},
});

/**
 * { settings, smtp: { configured, host, port, provider }, blockers: string[], loading, error, reload(), apply(data) }
 * apply(data) accepts a settings API response (or a settings object) and updates every consumer immediately.
 */
export function useMarketingSettings() {
  return useContext(MarketingSettingsContext) || EMPTY;
}

/** Accepts any of the shapes the settings API may return and normalises it. */
export function normalizeSettingsResponse(data, previous) {
  if (!data || typeof data !== "object") return previous || { settings: null, smtp: null, blockers: [] };
  const settings = data.settings && typeof data.settings === "object" ? data.settings : data;
  const smtpRaw = data.smtp ?? settings.smtp ?? null;
  let smtp = previous?.smtp ?? null;
  if (smtpRaw && typeof smtpRaw === "object") smtp = { ...smtpRaw, configured: Boolean(smtpRaw.configured) };
  else if (typeof data.smtpConfigured === "boolean") smtp = { configured: data.smtpConfigured, host: data.smtpHost || null };
  else if (typeof smtpRaw === "boolean") smtp = { configured: smtpRaw };
  const blockers = Array.isArray(data.blockers)
    ? data.blockers
    : Array.isArray(data.liveBlockers)
      ? data.liveBlockers
      : Array.isArray(data.liveModeBlockers)
        ? data.liveModeBlockers
        : previous?.blockers || [];
  return { settings, smtp, blockers };
}

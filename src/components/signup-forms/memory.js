"use client";

// What this browser remembers about each sign-up form (localStorage, per form): when it was last
// shown, when it was closed, whether the visitor signed up through it; plus "shown this visit"
// (sessionStorage). Every access tolerates storage being switched off.

const KEY = (id) => `pf_form_${id}`;
const SEEN = (id) => `pf_seen_${id}`;

export function formMemory(id) {
  let mem = {};
  try {
    mem = JSON.parse(localStorage.getItem(KEY(id)) || "{}") || {};
  } catch {
    mem = {};
  }
  let shownThisSession = false;
  try {
    shownThisSession = sessionStorage.getItem(SEEN(id)) === "1";
  } catch {
    // storage off
  }
  return { ...mem, shownThisSession };
}

export function rememberForm(id, patch) {
  try {
    const cur = JSON.parse(localStorage.getItem(KEY(id)) || "{}") || {};
    localStorage.setItem(KEY(id), JSON.stringify({ ...cur, ...patch }));
  } catch {
    // storage off
  }
}

export function markShown(id) {
  rememberForm(id, { lastShownAt: Date.now() });
  try {
    sessionStorage.setItem(SEEN(id), "1");
  } catch {
    // storage off
  }
}

const viewed = new Set();
/** Counts a view once per page load per form (never in preview). */
export function trackView(id) {
  if (!id || viewed.has(id)) return;
  viewed.add(id);
  try {
    fetch("/api/signup-forms/view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ formId: id }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // offline
  }
}
/** Lets the next page count its views again (called on navigation). */
export function resetViewTracking() {
  viewed.clear();
}

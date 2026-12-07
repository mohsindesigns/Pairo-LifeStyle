// A list screen's starting filter from its URL (e.g. /admin/orders?status=Packed, linked from the
// Dashboard), for a lazy useState initialiser. Admin screens render in the browser only (the admin
// layout waits for the session), so reading window.location here cannot cause a hydration mismatch.
export function urlParam(name, allowed, fallback) {
  if (typeof window === "undefined") return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return v != null && allowed.includes(v) ? v : fallback;
}

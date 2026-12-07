import { resolvePreferenceToken } from "@/lib/marketing/mailer";
import PreferencesClient from "./PreferencesClient";

// /email-preferences?t=<token>[&action=unsubscribe]: unsubscribe from (or back into) our emails
// without logging in. The token comes from the links in our emails (see src/lib/marketing/tokens.js).

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Email preferences",
  description: "Choose which emails you get from us.",
  robots: { index: false, follow: false, nocache: true },
  // The token in this URL must never leak to other sites through the Referer header.
  referrer: "no-referrer",
};

export default async function EmailPreferencesPage({ searchParams }) {
  const sp = (await searchParams) || {};
  const token = typeof sp.t === "string" ? sp.t.trim().slice(0, 64) : "";
  const intent = sp.action === "unsubscribe" ? "unsubscribe" : null;

  let initial;
  if (!token) {
    initial = { ok: false, reason: "missing" };
  } else {
    try {
      const r = await resolvePreferenceToken(token);
      initial = r.ok ? { ok: true, maskedEmail: r.maskedEmail, status: r.status, test: r.test } : { ok: false, reason: r.reason };
    } catch (err) {
      console.error("[marketing] preferences page lookup failed:", err?.message || err);
      initial = { ok: false, reason: "error" };
    }
  }

  return <PreferencesClient token={initial.ok ? token : ""} initial={initial} intent={intent} />;
}

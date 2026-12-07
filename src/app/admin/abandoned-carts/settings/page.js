"use client";

// Orders › Abandoned Carts › Settings: the master switch, the rules every reminder email follows, and
// how emails are sent (sender details, test or live).
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import AdminPageLayout from "@/components/admin/AdminPageLayout";
import RequirePermission from "@/components/admin/RequirePermission";
import { WP } from "@/components/admin/wp";
import { Notice } from "@/components/admin/wp-list";
import { CartsNavTabs, Switch, SendingNotices } from "@/components/admin/cart-reminders/parts";
import { can } from "@/lib/rbac";

export default function CartReminderSettingsPage() {
  return (
    <RequirePermission permission="orders.view">
      <SettingsScreen />
    </RequirePermission>
  );
}

const input = "h-[30px] px-2 rounded-[4px] border border-[#8c8f94] bg-white text-[14px] text-[#2c3338] focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] focus:outline-none";

function Row({ label, htmlFor, children, last = false }) {
  return (
    <div className={`grid grid-cols-1 md:grid-cols-[200px_1fr] gap-x-2.5 gap-y-1.5 py-3.5 ${last ? "" : "border-b border-[#f0f0f1]"}`}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="font-semibold text-[#1d2327] text-[14px] md:pt-[5px]">{label}</label>
      ) : (
        <span className="font-semibold text-[#1d2327] text-[14px] md:pt-[5px]">{label}</span>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const Desc = ({ children }) => <p className="mt-1 mb-0 text-[13px] text-[#646970] max-w-[640px]">{children}</p>;

function SettingsScreen() {
  const { data: session } = useSession();
  const canEdit = can(session?.user, "orders.update");
  const [form, setForm] = useState(null);
  const [sender, setSender] = useState(null);
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/admin/abandoned-carts/reminders/settings", { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) throw new Error(j.error || "Could not load the settings.");
        setForm({ ...j.settings, exclude: (j.settings.exclude || []).join("\n") });
        setSender(j.sender);
        setStatus(j.status);
      })
      .catch((e) => setError(e.message));
  }, []);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setS = (patch) => setSender((f) => ({ ...f, ...patch }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/abandoned-carts/reminders/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          exclude: String(form.exclude || "").split(/\r?\n/),
          sender: {
            fromName: sender.fromName,
            fromEmail: sender.fromEmail,
            replyTo: sender.replyTo,
            physicalAddress: sender.physicalAddress,
            deliveryMode: sender.deliveryMode,
          },
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not save the settings.");
      setForm({ ...j.settings, exclude: (j.settings.exclude || []).join("\n") });
      setSender(j.sender);
      setStatus(j.status);
      setNotice("Settings saved.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <AdminPageLayout title="Abandoned Carts">
      <CartsNavTabs active="settings" />
      <SendingNotices status={status} showState={false} />
      {notice && <Notice type="success" onDismiss={() => setNotice("")}>{notice}</Notice>}
      {error && <Notice type="error" onDismiss={() => setError("")}>{error}</Notice>}
      {!form ? (
        <p className={WP.muted}>{error ? "" : "Loading…"}</p>
      ) : (
        <form onSubmit={save}>
          <fieldset disabled={!canEdit} className="m-0 p-0 border-0 min-w-0">
            <section className={`${WP.card} mt-2.5`}>
              <h2 className="m-0 px-3 py-2 border-b border-[#c3c4c7] text-[14px] font-semibold text-[#1d2327]">Reminder email settings</h2>
              <div className="px-3">
                <Row label="Automatic emails">
                  <span className="inline-flex pt-[6px] text-[14px]">
                    <Switch checked={form.enabled} onChange={(v) => set({ enabled: v })} label={form.enabled ? "On" : "Off"} srLabel="Automatic emails" />
                  </span>
                  <Desc>Turn off to pause every reminder email at once.</Desc>
                </Row>
                <Row label="A cart counts as left after" htmlFor="ac-idle">
                  <div className="flex items-center gap-1.5 text-[14px] flex-wrap">
                    <input id="ac-idle" type="number" min="5" max="10080" inputMode="numeric" required value={form.idleMinutes} onChange={(e) => set({ idleMinutes: e.target.value })} className={`${input} w-[64px]`} /> minutes of no activity
                  </div>
                </Row>
                <Row label="Who receives emails">
                  <div className="flex flex-col gap-2 md:pt-[5px] text-[14px]">
                    <label className="flex gap-1.5 items-start cursor-pointer">
                      <input type="radio" name="ac-who" className="mt-[3px]" checked={form.audience === "everyone"} onChange={() => set({ audience: "everyone" })} />
                      <span>Every shopper who entered an email at checkout</span>
                    </label>
                    <label className="flex gap-1.5 items-start cursor-pointer">
                      <input type="radio" name="ac-who" className="mt-[3px]" checked={form.audience === "opted_in"} onChange={() => set({ audience: "opted_in" })} />
                      <span>Only shoppers who agreed to marketing emails</span>
                    </label>
                    <p className="mt-0.5 mb-0 text-[13px] text-[#646970] max-w-[640px]">
                      Reminder emails about a shopper&rsquo;s own cart are usually allowed without marketing consent in the US (CAN-SPAM) as long as every email has an unsubscribe link and your address. Check your own legal advice.
                    </p>
                  </div>
                </Row>
                <Row label="Don't email the same address more than" htmlFor="ac-freq">
                  <div className="flex items-center gap-1.5 text-[14px] flex-wrap">
                    <input id="ac-freq" type="number" min="1" max="50" inputMode="numeric" required value={form.frequency.count} onChange={(e) => set({ frequency: { ...form.frequency, count: e.target.value } })} className={`${input} w-[54px]`} />
                    cart reminder sequence every
                    <input aria-label="Days" type="number" min="1" max="365" inputMode="numeric" required value={form.frequency.days} onChange={(e) => set({ frequency: { ...form.frequency, days: e.target.value } })} className={`${input} w-[54px]`} />
                    days
                  </div>
                  <Desc>If the same shopper leaves another cart sooner, that cart is not emailed.</Desc>
                </Row>
                <Row label="Stop after" htmlFor="ac-stop">
                  <div className="flex items-center gap-1.5 text-[14px]">
                    <input id="ac-stop" type="number" min="1" max="90" inputMode="numeric" required value={form.stopAfterDays} onChange={(e) => set({ stopAfterDays: e.target.value })} className={`${input} w-[54px]`} /> days
                  </div>
                  <Desc>Carts older than this are never emailed.</Desc>
                </Row>
                <Row label="Exclude" htmlFor="ac-ex" last>
                  <textarea
                    id="ac-ex"
                    rows={4}
                    value={form.exclude}
                    onChange={(e) => set({ exclude: e.target.value })}
                    className="block w-full md:w-[420px] max-w-full border border-[#8c8f94] rounded-[4px] px-2 py-1.5 text-[13px] font-mono resize-y focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] focus:outline-none"
                    spellCheck={false}
                  />
                  <Desc>One email address or @domain per line. These addresses never receive reminder emails.</Desc>
                </Row>
              </div>
            </section>

            {sender && (
              <section id="sending" className={`${WP.card} mt-5 scroll-mt-16`}>
                <h2 className="m-0 px-3 py-2 border-b border-[#c3c4c7] text-[14px] font-semibold text-[#1d2327]">Sending</h2>
                <div className="px-3">
                  <Row label="Delivery">
                    <div className="flex flex-col gap-2 md:pt-[5px] text-[14px]">
                      <label className="flex gap-1.5 items-start cursor-pointer">
                        <input type="radio" name="ac-mode" className="mt-[3px]" checked={sender.deliveryMode === "live"} onChange={() => setS({ deliveryMode: "live" })} />
                        <span><strong>Live:</strong> emails are delivered to shoppers</span>
                      </label>
                      <label className="flex gap-1.5 items-start cursor-pointer">
                        <input type="radio" name="ac-mode" className="mt-[3px]" checked={sender.deliveryMode !== "live"} onChange={() => setS({ deliveryMode: "sandbox" })} />
                        <span><strong>Test mode:</strong> emails are recorded in Activity but not delivered</span>
                      </label>
                      {!sender.smtpConfigured && (
                        <p className="mt-0.5 mb-0 text-[13px] text-[#b32d2e] max-w-[640px]">The mail server (SMTP) is not set up on this server, so Live cannot be switched on.</p>
                      )}
                    </div>
                  </Row>
                  <Row label="From name" htmlFor="ac-from-name">
                    <input id="ac-from-name" type="text" maxLength={120} value={sender.fromName || ""} onChange={(e) => setS({ fromName: e.target.value })} className={`${input} w-full md:w-[320px]`} />
                    <Desc>Also used for {"{{store_name}}"} in the emails.</Desc>
                  </Row>
                  <Row label="From email" htmlFor="ac-from-email">
                    <input id="ac-from-email" type="email" maxLength={254} value={sender.fromEmail || ""} onChange={(e) => setS({ fromEmail: e.target.value })} className={`${input} w-full md:w-[320px]`} placeholder={status?.sendFrom?.match(/<([^>]+)>/)?.[1] || ""} />
                    <Desc>Leave empty to use the store&rsquo;s normal sending address. It must be an address your mail server is allowed to send from.</Desc>
                  </Row>
                  <Row label="Reply-to" htmlFor="ac-reply">
                    <input id="ac-reply" type="email" maxLength={254} value={sender.replyTo || ""} onChange={(e) => setS({ replyTo: e.target.value })} className={`${input} w-full md:w-[320px]`} />
                    <Desc>Where replies go. Leave empty to use the From email.</Desc>
                  </Row>
                  <Row label="Business address" htmlFor="ac-address" last>
                    <textarea
                      id="ac-address"
                      rows={3}
                      maxLength={500}
                      value={sender.physicalAddress || ""}
                      onChange={(e) => setS({ physicalAddress: e.target.value })}
                      className="block w-full md:w-[420px] max-w-full border border-[#8c8f94] rounded-[4px] px-2 py-1.5 text-[14px] resize-y focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] focus:outline-none"
                    />
                    <Desc>Your postal address, shown in the footer of every email as {"{{store_address}}"}.</Desc>
                  </Row>
                </div>
              </section>
            )}
            <div className="mt-2.5">
              <button type="submit" disabled={saving || !canEdit} className={`${WP.btnPrimary} min-h-[32px] px-3`}>{saving ? "Saving…" : "Save Changes"}</button>
            </div>
          </fieldset>
        </form>
      )}
    </AdminPageLayout>
  );
}

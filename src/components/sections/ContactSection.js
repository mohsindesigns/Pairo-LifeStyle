"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { Mail, Phone, MapPin, ArrowRight, Clock } from "lucide-react";
import { useSiteData } from "@/context/SiteContext";
import TurnstileWidget from "@/components/common/TurnstileWidget";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { OPT_IN_TEXT } from "@/lib/marketing/consent-text";
import { socialHref } from "@/lib/socialLinks";
import { displayCase } from "./_shared";

const InstagramIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
  </svg>
);

const TwitterIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M23 3a10.9 10.9 0 0 1-3.14 1.53 4.48 4.48 0 0 0-7.86 3v1A10.66 10.66 0 0 1 3 4s-4 9 5 13a11.64 11.64 0 0 1-7 2c9 5 20 0 20-11.5a4.5 4.5 0 0 0-.08-.83A7.72 7.72 0 0 0 23 3z"></path>
  </svg>
);

const LinkedinIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"></path>
    <rect x="2" y="9" width="4" height="12"></rect>
    <circle cx="4" cy="4" r="2"></circle>
  </svg>
);

const FacebookIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"></path>
  </svg>
);

const YoutubeIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22.54 6.42a2.78 2.78 0 0 0-1.95-1.96C18.88 4 12 4 12 4s-6.88 0-8.59.46A2.78 2.78 0 0 0 1.46 6.42 29 29 0 0 0 1 12a29 29 0 0 0 .46 5.58 2.78 2.78 0 0 0 1.95 1.95C5.12 20 12 20 12 20s6.88 0 8.59-.47a2.78 2.78 0 0 0 1.95-1.95A29 29 0 0 0 23 12a29 29 0 0 0-.46-5.58z"></path>
    <polygon points="9.75 15.02 15.5 12 9.75 8.98 9.75 15.02"></polygon>
  </svg>
);

const TiktokIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.75a4.85 4.85 0 0 1-1.01-.06z" />
  </svg>
);

const PinterestIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path d="M12 0C5.373 0 0 5.372 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738a.36.36 0 0 1 .083.345l-.333 1.36c-.053.22-.174.267-.402.161-1.499-.698-2.436-2.889-2.436-4.649 0-3.785 2.75-7.262 7.929-7.262 4.163 0 7.398 2.967 7.398 6.931 0 4.136-2.607 7.464-6.227 7.464-1.216 0-2.359-.632-2.75-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0z" />
  </svg>
);

const SnapchatIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path d="M12.004 2c-2.782 0-5.667 1.373-5.667 5.176v.656c-.379-.093-.752-.24-1.117-.45-.181-.105-.376-.156-.566-.156-.512 0-.962.308-1.115.82-.12.406-.005.826.309 1.11.317.287.747.483 1.274.633-.107.303-.157.61-.146.92.015.44.165.82.432 1.113-.45.32-.854.7-1.207 1.138-.476.589-.72 1.264-.72 1.998 0 .6.136 1.17.406 1.697.548 1.072 1.565 1.855 2.995 2.328.176.532.337.77.546.863.112.05.258.075.443.075.19 0 .423-.03.696-.093a4.9 4.9 0 0 1 1.095-.122c.266 0 .52.024.756.07.584.114 1.07.432 1.563.766.396.265.841.4 1.292.4s.896-.135 1.292-.4c.493-.334.979-.652 1.563-.766.236-.046.49-.07.756-.07.38 0 .749.04 1.095.122.273.063.506.093.696.093.185 0 .331-.025.443-.075.209-.093.37-.331.546-.863 1.43-.473 2.447-1.256 2.995-2.328.27-.527.406-1.097.406-1.697 0-.734-.244-1.41-.72-1.998a7.07 7.07 0 0 0-1.207-1.138c.267-.293.417-.673.432-1.113.011-.31-.039-.617-.146-.92.527-.15.957-.346 1.274-.633.314-.284.429-.704.309-1.11-.153-.512-.603-.82-1.115-.82-.19 0-.385.051-.566.156-.365.21-.738.357-1.117.45v-.656C17.671 3.373 14.786 2 12.004 2z" />
  </svg>
);

const WhatsappIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" />
  </svg>
);

const CONTACT_SOCIAL_ICONS = {
  instagram: InstagramIcon,
  twitter: TwitterIcon,
  linkedin: LinkedinIcon,
  facebook: FacebookIcon,
  youtube: YoutubeIcon,
  tiktok: TiktokIcon,
  pinterest: PinterestIcon,
  snapchat: SnapchatIcon,
  whatsapp: WhatsappIcon,
};

const escapeHtmlAttr = (v) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export default function ContactSection({
  officeLabel = "Contact",
  officeTitle = "We are here to help",
  address = "123 Artisan Row, Florence, Italy 50123",
  officeHours = "",
  bespokeFittingText = "",
  channels = [
    { label: "General Inquiries", value: "support@pairolifestyle.com" },
    { label: "Press & Media", value: "support@pairolifestyle.com" }
  ],
  socialLabel = "Follow us",
  socialLinks = [],
  formTitle = "Send us a message",
  formSubtitle = "",
  subjects = "General Inquiry, Order Status, Bespoke Request, Wholesale",
  buttonText = "Send message"
}) {
  const subjectList = typeof subjects === 'string'
    ? subjects.split(',').map(s => s.trim())
    : Array.isArray(subjects) ? subjects : ["General Inquiry"];

  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  // "Email me about new arrivals and offers": unticked until the visitor ticks it.
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const turnstileRef = useRef(null);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    subject: subjectList[0],
    message: "",
    hp_field: ""
  });

  const handleSubmit = async (e) => {
    e.preventDefault();

    const nameClean = formData.name.trim();
    const emailClean = formData.email.trim();
    const messageClean = formData.message.trim();

    if (!nameClean || nameClean.length < 2 || nameClean.length > 50 || !/^[A-Za-z\s\-]+$/.test(nameClean)) {
      toast.error("Please enter a valid name (2-50 characters, letters/spaces only).");
      return;
    }
    if (!emailClean || !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(emailClean)) {
      toast.error("Please enter a valid email address.");
      return;
    }
    if (!messageClean || messageClean.length < 10 || messageClean.length > 1000) {
      toast.error("Message must be between 10 and 1000 characters.");
      return;
    }
    if (formData.hp_field) {
      // Honeypot field filled - silent fail for spam bots
      setFormData({ name: "", email: "", subject: subjectList[0], message: "", hp_field: "" });
      toast.success("Message sent!");
      return;
    }

    if (!turnstileToken) {
      toast.error("Please complete the security check.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nameClean,
          email: emailClean,
          subject: formData.subject,
          message: messageClean,
          hp_field: formData.hp_field,
          marketingOptIn,
          turnstileToken,
          sourcePage: window.location.pathname
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message || "Message sent!");
        setFormData({ name: "", email: "", subject: subjectList[0], message: "", hp_field: "" });
        setMarketingOptIn(false);
        setTurnstileToken("");
        turnstileRef.current?.reset();
      } else {
        toast.error(data.error || "Failed to send message");
        turnstileRef.current?.reset();
        setTurnstileToken("");
      }
    } catch (err) {
      toast.error("Network error. Please try again.");
      turnstileRef.current?.reset();
      setTurnstileToken("");
    } finally {
      setLoading(false);
    }
  };

  const siteData = useSiteData() || {};
  const whatsappUrl = (siteData.brand || {}).whatsappUrl;
  const activeSocials = Array.isArray(socialLinks) && socialLinks.length > 0
    ? socialLinks.filter(s => s.url && s.platform)
    : [];
  const finalSocials = [...activeSocials];
  if (whatsappUrl && !finalSocials.some(s => s.platform?.toLowerCase() === "whatsapp")) {
    finalSocials.push({ platform: "whatsapp", url: whatsappUrl });
  }

  const hoursLines = officeHours ? officeHours.split("\n").filter(Boolean) : [];
  const labelCls = "block mb-2 font-[family-name:var(--font-ui)] text-[12px] font-medium text-ink";
  const linkCls = "font-[family-name:var(--font-ui)] text-[16px] text-ink break-all underline decoration-line underline-offset-4 hover:decoration-ink transition-colors";

  return (
    <section id="contact-form" className="pl-section bg-paper scroll-mt-24">
      <div className="pl-container grid gap-16 lg:grid-cols-12 lg:gap-24">
        {/* Contact details */}
        <aside className="lg:col-span-5">
          {officeLabel && <p className="pl-eyebrow mb-4">{displayCase(officeLabel)}</p>}
          <h2 className="pl-display-m text-ink">{displayCase(officeTitle)}</h2>

          <dl className="mt-10 border-t border-line">
            {address && (
              <div className="grid grid-cols-[28px_1fr] gap-3 border-b border-line py-6">
                <MapPin className="mt-0.5 h-[18px] w-[18px] text-brass" strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <dt className="pl-eyebrow">Address</dt>
                  <dd className="mt-2 font-[family-name:var(--font-ui)] text-[16px] leading-relaxed text-ink">{address}</dd>
                </div>
              </div>
            )}
            {channels.map((channel, i) => {
              const val = channel.value || "";
              const href = val.includes("@")
                ? `mailto:${val}`
                : /^[\d\s\+\-\(\)]+$/.test(val.trim())
                  ? `tel:${val.replace(/\s/g, "")}`
                  : val.startsWith("http") ? val : null;
              const Icon = val.includes("@") ? Mail : Phone;
              return (
                <div key={i} className="grid grid-cols-[28px_1fr] gap-3 border-b border-line py-6">
                  <Icon className="mt-0.5 h-[18px] w-[18px] text-brass" strokeWidth={1.5} aria-hidden="true" />
                  <div>
                    <dt className="pl-eyebrow">{channel.label}</dt>
                    <dd className="mt-2">
                      {href && href.startsWith("mailto:") ? (
                        // Cloudflare's email obfuscation rewrites addresses in the HTML and decodes them with a script,
                        // so visitors first saw "[email protected]". The email_off markers are Cloudflare's opt-out.
                        <span
                          dangerouslySetInnerHTML={{
                            __html: `<!--email_off--><a href="mailto:${escapeHtmlAttr(val)}" class="${linkCls}">${escapeHtmlAttr(val)}</a><!--/email_off-->`,
                          }}
                        />
                      ) : href ? (
                        <a href={href} className={linkCls}>{val}</a>
                      ) : (
                        <p className="font-[family-name:var(--font-ui)] text-[16px] text-ink break-all">{val}</p>
                      )}
                    </dd>
                  </div>
                </div>
              );
            })}
            {(hoursLines.length > 0 || bespokeFittingText) && (
              <div className="grid grid-cols-[28px_1fr] gap-3 border-b border-line py-6">
                <Clock className="mt-0.5 h-[18px] w-[18px] text-brass" strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <dt className="pl-eyebrow">Hours</dt>
                  <dd className="mt-2 space-y-1 font-[family-name:var(--font-ui)] text-[15px] leading-relaxed text-ink-soft">
                    {hoursLines.map((l, i) => <p key={i}>{l}</p>)}
                    {bespokeFittingText && <p className="pt-2">{bespokeFittingText}</p>}
                  </dd>
                </div>
              </div>
            )}
          </dl>

          <p className="mt-8 font-[family-name:var(--font-ui)] text-[14px] leading-relaxed text-stone">
            For a made-to-measure piece, the{" "}
            <Link href="/custom-jacket" className="pl-link">custom jacket form</Link> is the quickest way to start.
          </p>

          {finalSocials.length > 0 && (
            <div className="mt-10">
              <p className="pl-eyebrow mb-4">{displayCase(socialLabel)}</p>
              <div className="flex flex-wrap gap-2">
                {finalSocials.map((s, i) => {
                  const SocialIcon = CONTACT_SOCIAL_ICONS[s.platform?.toLowerCase()] || InstagramIcon;
                  return (
                    <a
                      key={i}
                      href={s.url === "#" ? s.url : socialHref(s.platform, s.url) || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={s.platform}
                      className="flex h-11 w-11 items-center justify-center border border-line text-ink transition-colors duration-300 hover:border-ink hover:bg-ink hover:text-paper [&_svg]:h-[18px] [&_svg]:w-[18px]"
                    >
                      <SocialIcon />
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* Form */}
        <div className="lg:col-span-7">
          <div className="border border-line bg-bone/50 p-6 sm:p-10 lg:p-14">
            {formSubtitle && <p className="pl-eyebrow mb-3">{displayCase(formSubtitle)}</p>}
            <h2 className="pl-display-s text-ink">{displayCase(formTitle)}</h2>

            <form className="mt-10 space-y-6" onSubmit={handleSubmit}>
              <div className="grid gap-6 sm:grid-cols-2">
                <div>
                  <label htmlFor="contact-name" className={labelCls}>Name</label>
                  <input
                    id="contact-name"
                    required
                    type="text"
                    autoComplete="name"
                    value={formData.name}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                    className="pl-input"
                    placeholder="Your name"
                  />
                </div>
                <div>
                  <label htmlFor="contact-email" className={labelCls}>Email</label>
                  <input
                    id="contact-email"
                    required
                    type="email"
                    autoComplete="email"
                    value={formData.email}
                    onChange={e => setFormData({ ...formData, email: e.target.value })}
                    className="pl-input"
                    placeholder="you@example.com"
                  />
                </div>
              </div>

              <div>
                <span className={labelCls}>Subject</span>
                <ThemedSelect
                  value={formData.subject}
                  onChange={e => setFormData({ ...formData, subject: e.target.value })}
                  className="pl-input cursor-pointer"
                >
                  {subjectList.map(sub => (
                    <option key={sub}>{sub}</option>
                  ))}
                </ThemedSelect>
              </div>

              <div>
                <label htmlFor="contact-message" className={labelCls}>Message</label>
                <textarea
                  id="contact-message"
                  required
                  rows="6"
                  value={formData.message}
                  onChange={e => setFormData({ ...formData, message: e.target.value })}
                  className="pl-input !h-auto min-h-[160px] resize-y py-3.5"
                  placeholder="Tell us how we can help"
                />
                <p className="mt-1.5 text-right font-[family-name:var(--font-ui)] text-[12px] text-stone">{formData.message.trim().length}/1000</p>
              </div>

              <label className="flex cursor-pointer select-none items-start gap-3">
                <input
                  type="checkbox"
                  name="marketingOptIn"
                  checked={marketingOptIn}
                  onChange={(e) => setMarketingOptIn(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-ink"
                />
                <span className="font-[family-name:var(--font-ui)] text-[13px] leading-relaxed text-ink-soft">{OPT_IN_TEXT.contact}</span>
              </label>

              <input type="text" className="hidden" value={formData.hp_field} onChange={e => setFormData({ ...formData, hp_field: e.target.value })} tabIndex="-1" autoComplete="off" />

              <TurnstileWidget
                ref={turnstileRef}
                onVerify={(token) => setTurnstileToken(token)}
                onExpire={() => setTurnstileToken("")}
              />

              <button disabled={loading} className="pl-btn pl-btn-primary pl-btn-block group disabled:opacity-60">
                {loading ? "Sending…" : displayCase(buttonText)}
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" strokeWidth={1.5} />
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}

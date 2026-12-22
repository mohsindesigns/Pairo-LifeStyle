// The store's social profiles (Settings › General › Social Links): the platforms the admin can fill in, and the links the
// footer shows. Pure, so the footer, the admin screen, the SEO data and the tests share one set of rules.

export const SOCIAL_PLATFORMS = [
  { key: "facebook", label: "Facebook", placeholder: "https://www.facebook.com/yourpage" },
  { key: "instagram", label: "Instagram", placeholder: "https://www.instagram.com/yourprofile" },
  { key: "pinterest", label: "Pinterest", placeholder: "https://www.pinterest.com/yourprofile" },
  { key: "twitter", label: "X (Twitter)", placeholder: "https://x.com/yourprofile" },
  { key: "youtube", label: "YouTube", placeholder: "https://www.youtube.com/@yourchannel" },
  { key: "tiktok", label: "TikTok", placeholder: "https://www.tiktok.com/@yourprofile" },
  { key: "linkedin", label: "LinkedIn", placeholder: "https://www.linkedin.com/company/yourpage" },
  { key: "snapchat", label: "Snapchat", placeholder: "https://www.snapchat.com/add/yourprofile" },
  { key: "whatsapp", label: "WhatsApp", placeholder: "+1 555 123 4567 or https://wa.me/15551234567" },
];

export const socialLabel = (platform) => SOCIAL_PLATFORMS.find((p) => p.key === platform)?.label || platform;

/** The link to open: adds a missing https://, turns a WhatsApp phone number into a wa.me link. "" when it isn't a link. */
export function socialHref(platform, value) {
  const v = String(value || "").trim();
  if (!v) return "";
  if (String(platform).toLowerCase() === "whatsapp" && /^\+?[\d\s().-]+$/.test(v)) {
    const digits = v.replace(/\D/g, "");
    return digits.length >= 7 ? `https://wa.me/${digits}` : "";
  }
  if (/^https?:\/\//i.test(v)) return v;
  return /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(v) ? `https://${v}` : "";
}

/** The profiles to show, in the admin's order: ticked, with a working link. [{ platform, label, href }] */
export function visibleSocials(socialLinks, whatsappUrl = "") {
  const list = (Array.isArray(socialLinks) ? socialLinks : [])
    .filter((s) => s?.platform && s.enabled)
    .map((s) => ({ platform: s.platform.toLowerCase(), label: socialLabel(s.platform.toLowerCase()), href: socialHref(s.platform, s.url) }))
    .filter((s) => s.href);
  const whatsapp = socialHref("whatsapp", whatsappUrl);
  if (whatsapp && !(socialLinks || []).some((s) => s?.platform === "whatsapp" && s.url)) list.push({ platform: "whatsapp", label: "WhatsApp", href: whatsapp });
  return list;
}

/** Every platform for the admin screen: the saved ones in their order, then the ones never filled in. */
export function socialRows(socialLinks) {
  const saved = (Array.isArray(socialLinks) ? socialLinks : []).filter((s) => s?.platform);
  return [...saved, ...SOCIAL_PLATFORMS.filter((p) => !saved.some((s) => s.platform === p.key)).map((p) => ({ platform: p.key, url: "", enabled: false }))];
}

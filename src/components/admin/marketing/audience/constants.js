// Client-safe constants shared by the audience UI and its API routes.

/** The checkbox an admin must tick to add or import people as subscribed. */
export const ATTEST_LABEL = "These people gave permission to be emailed";
export const ATTEST_LABEL_ONE = "This person gave permission to be emailed";

/** What gets stored as the consent text when an admin attests consent. */
export function manualConsentText(staffEmail) {
  return `Added as subscribed by ${staffEmail || "an admin"}, who confirmed: "${ATTEST_LABEL_ONE}."`;
}

export function importConsentText(staffEmail, fileName) {
  return `Imported as subscribed${fileName ? ` from "${String(fileName).slice(0, 120)}"` : ""} by ${staffEmail || "an admin"}, who confirmed: "${ATTEST_LABEL}."`;
}

export const LIST_COLORS = ["#2271b1", "#00a32a", "#dba617", "#d63638", "#8c5ac8", "#0e9aa7", "#e26f2a", "#646970"];

/** Import limits. */
export const IMPORT_MAX_ROWS = 50000;
export const IMPORT_CHUNK_ROWS = 2000;
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024;

/** Contact fields a CSV column can be mapped to. */
export const IMPORT_FIELDS = [
  { key: "email", label: "Email", required: true },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "fullName", label: "Full name (split into first / last)" },
  { key: "phone", label: "Phone" },
  { key: "tags", label: "Tags (separated by ; or ,)" },
];

/** Header aliases used to suggest the column mapping. */
export const IMPORT_ALIASES = {
  email: ["email", "e-mail", "email address", "emailaddress", "mail", "e_mail", "email_address", "user email"],
  firstName: ["first name", "firstname", "first_name", "given name", "fname", "first"],
  lastName: ["last name", "lastname", "last_name", "surname", "family name", "lname", "last"],
  fullName: ["name", "full name", "fullname", "full_name", "customer name", "contact name"],
  phone: ["phone", "phone number", "telephone", "tel", "mobile", "phone_number", "cell"],
  tags: ["tags", "tag", "labels", "label"],
};

export function suggestMapping(headers) {
  const norm = (h) => String(h || "").trim().toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ");
  const mapping = {};
  const used = new Set();
  for (const field of Object.keys(IMPORT_ALIASES)) {
    const aliases = IMPORT_ALIASES[field].map(norm);
    const idx = headers.findIndex((h, i) => !used.has(i) && aliases.includes(norm(h)));
    if (idx >= 0) {
      mapping[field] = idx;
      used.add(idx);
    }
  }
  if (mapping.email === undefined) {
    const idx = headers.findIndex((h, i) => !used.has(i) && /mail/i.test(String(h)));
    if (idx >= 0) mapping.email = idx;
  }
  // A full name column is only useful when there are no separate first/last columns.
  if (mapping.fullName !== undefined && (mapping.firstName !== undefined || mapping.lastName !== undefined)) delete mapping.fullName;
  return mapping;
}

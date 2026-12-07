import crypto from "crypto";

// One-time links (verify an email, confirm an email change): the email gets the token, the
// database keeps only its sha256, so someone who can read the database (or a leaked API
// response) can't use a stored value to verify an address they don't own.

export const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

/** { token: for the link, hash: to store } */
export function newEmailToken() {
  const token = crypto.randomBytes(32).toString("hex");
  return { token, hash: hashToken(token) };
}

/** Matches a stored token: hashed (now) or, for links sent before tokens were hashed, plain. */
export function tokenMatch(token) {
  const t = typeof token === "string" ? token : "";
  return { $in: [hashToken(t), t] };
}

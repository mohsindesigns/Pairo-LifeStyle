// CSV parsing / writing for contact import and export. Pure, dependency-free, client- and server-safe.
// Handles: UTF-8 BOM, CRLF / LF / CR line ends, quoted fields with commas, quotes ("") and line
// breaks inside, ; or tab delimited files (auto-detected), blank lines, ragged rows.

// Same pattern as EMAIL_RE in src/models/MarketingContact.js (kept in sync by hand: the model
// imports mongoose and cannot be loaded in the browser).
export const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

function detectDelimiter(text) {
  // Look at the first line only (outside quotes).
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let inQ = false;
  for (let i = 0; i < text.length && i < 20000; i++) {
    const ch = text[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ && (ch === "\n" || ch === "\r")) break;
    else if (!inQ && ch in counts) counts[ch]++;
  }
  let best = ",";
  for (const d of [";", "\t"]) if (counts[d] > counts[best]) best = d;
  return best;
}

/**
 * @param {string} input CSV text
 * @param {{ delimiter?: string, maxRows?: number }} [opts]
 * @returns {{ headers: string[], rows: string[][], delimiter: string, truncated: boolean }}
 *   rows exclude the header row; blank lines are skipped.
 */
export function parseCsv(input, { delimiter, maxRows = Infinity } = {}) {
  let text = String(input ?? "");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const d = delimiter || detectDelimiter(text);
  const out = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let quotedField = false;
  let truncated = false;
  const n = text.length;

  const endField = () => {
    row.push(quotedField ? field : field.trim());
    field = "";
    quotedField = false;
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === "")) out.push(row);
    row = [];
  };

  for (let i = 0; i < n; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field.trim() === "") {
      // opening quote (leading spaces before it are dropped)
      field = "";
      inQuotes = true;
      quotedField = true;
    } else if (ch === d) {
      endField();
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      if (out.length > maxRows + 1) {
        truncated = true;
        break;
      }
    } else if (quotedField) {
      // text after a closing quote, e.g. "abc"def -> keep it
      field += ch;
    } else field += ch;
  }
  if (!truncated && (field !== "" || row.length)) endRow();

  const headers = (out.shift() || []).map((h) => String(h).trim());
  let rows = out;
  if (rows.length > maxRows) {
    rows = rows.slice(0, maxRows);
    truncated = true;
  }
  return { headers, rows, delimiter: d, truncated };
}

const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV cell. Cells that a spreadsheet would run as a formula get a leading ' (CSV injection guard). */
export function csvCell(value) {
  if (value === null || value === undefined) return "";
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s) || /^\s|\s$/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function csvRow(values) {
  return values.map(csvCell).join(",") + "\r\n";
}

/** Undo the export's formula guard on import: "'+1 555" -> "+1 555". */
export function unguard(s) {
  return typeof s === "string" && /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

function cell(row, idx) {
  if (idx === undefined || idx === null || idx === "" || idx < 0) return "";
  return unguard(String(row[idx] ?? "")).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
}

export function normalizeImportTag(t) {
  return String(t ?? "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 50);
}

/**
 * Validate and de-duplicate mapped rows.
 * @param {string[][]} rows parsed data rows
 * @param {{ email: number, firstName?: number, lastName?: number, fullName?: number, phone?: number, tags?: number }} mapping column indexes
 * @returns {{ valid: Array<{ row, email, firstName, lastName, phone, tags }>, invalid: Array<{ row, value, reason }>, duplicates: Array<{ row, email }> }}
 *   `row` is the 1-based data row number (the header is row 0).
 */
export function prepareImportRows(rows, mapping) {
  const valid = [];
  const invalid = [];
  const duplicates = [];
  const seen = new Set();
  rows.forEach((r, i) => {
    const rowNo = i + 1;
    const raw = cell(r, mapping.email);
    const email = raw.toLowerCase().replace(/^mailto:/, "");
    if (!email) {
      invalid.push({ row: rowNo, value: "", reason: "Missing email" });
      return;
    }
    if (email.length > 254 || !EMAIL_RE.test(email)) {
      invalid.push({ row: rowNo, value: raw.slice(0, 120), reason: "Not a valid email address" });
      return;
    }
    if (seen.has(email)) {
      duplicates.push({ row: rowNo, email });
      return;
    }
    seen.add(email);
    let firstName = cell(r, mapping.firstName).slice(0, 100);
    let lastName = cell(r, mapping.lastName).slice(0, 100);
    if (!firstName && !lastName && mapping.fullName !== undefined) {
      const full = cell(r, mapping.fullName).replace(/\s+/g, " ");
      const sp = full.indexOf(" ");
      firstName = (sp > 0 ? full.slice(0, sp) : full).slice(0, 100);
      lastName = (sp > 0 ? full.slice(sp + 1) : "").slice(0, 100);
    }
    const tags = mapping.tags !== undefined
      ? [...new Set(cell(r, mapping.tags).split(/[;,|]/).map(normalizeImportTag).filter(Boolean))].slice(0, 20)
      : [];
    valid.push({ row: rowNo, email, firstName, lastName, phone: cell(r, mapping.phone).slice(0, 50), tags });
  });
  return { valid, invalid, duplicates };
}

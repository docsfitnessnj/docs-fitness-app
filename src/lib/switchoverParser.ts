import * as XLSX from 'xlsx';

// SOMBLE SWITCHOVER ROUND: parses an admin-uploaded/pasted CSV into the
// shape admin_switchover_replace_pending() expects -- a preview is built
// first (this module's own job, mirroring scheduledWeekParser.ts's own
// established "preview then confirm" shape exactly), shown to Doc, and
// only her explicit confirm actually writes anything.
//
// Columns: email, name, type (monthly or class_pack), paid_through (date,
// monthly only), discount (none, family, or hybrid, monthly only),
// credits (class_pack only).

export type SwitchoverType = 'monthly' | 'class_pack';
export type SwitchoverDiscount = 'none' | 'family' | 'hybrid';

export type ParsedSwitchoverRow = {
  email: string;
  name: string;
  type: SwitchoverType;
  // ISO yyyy-mm-dd, monthly only -- null otherwise.
  paidThrough: string | null;
  // Monthly only -- always 'none' for a class_pack row.
  discount: SwitchoverDiscount;
  // class_pack only -- null for a monthly row.
  credits: number | null;
};

export type SwitchoverImportPreview = {
  rows: ParsedSwitchoverRow[];
  // Human-readable issues: an unreadable file, a row with a bad type, an
  // unparseable date, a missing required field, or a later row that
  // replaced an earlier one sharing the same email+type (the exact pair
  // admin_switchover_replace_pending's own unique index keys on, so a
  // genuine CSV duplicate here would otherwise fail that single-statement
  // insert outright -- de-duping in the parser, last occurrence wins,
  // keeps that error from ever reaching the database at all).
  problems: string[];
};

function normalizeRow(row: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.trim().toLowerCase()] = v == null ? '' : String(v).trim();
  }
  return out;
}

// Round 95: a real, confirmed TZ off-by-one bug, found while fixing the
// identical bug class in scheduledWeekParser.ts and verified directly
// against THIS file's own current, already-merged code (never just read
// and assumed) -- confirmed with real XLSX.read() round trips across
// four real timezones (UTC, America/New_York, Asia/Tokyo, Pacific/
// Kiritimati): feeding a plain ISO-text paid_through ("2027-01-15")
// through `XLSX.read(csvText, {type:'string', cellDates:true})` and then
// reading the resulting Date object with LOCAL getters (what the prior
// version of this function did) gives 2027-01-14 in America/New_York --
// this gym's own real timezone -- wrong, and never caught before because
// every prior test of this file happened to run in UTC, where the bug is
// invisible. The m/d/yyyy format was unaffected by this specific bug
// (SheetJS's own CSV-text date sniffing constructs that shape's Date
// local-midnight-anchored, not UTC-anchored, so local getters recovered
// it correctly there) -- but an inconsistency between the two documented
// formats, where only one of them is timezone-safe, is exactly the kind
// of landmine this round exists to remove, not just patch around.
//
// The fix, shared with scheduledWeekParser.ts's own fix: XLSX.read()
// below is called with `raw: true`, never `cellDates: true` -- "plaintext
// parsing will not parse values" is SheetJS's own documented meaning,
// confirmed directly to make every CSV cell (date-shaped or not) come
// back as its exact original string, with zero sniffing of any kind.
// This file only ever reads a pasted/uploaded CSV, never a real binary
// .xlsx (SwitchoverScreen.tsx's own file picker is `accept=".csv,text/
// csv,text/plain"`, confirmed directly), so there is no real Excel date-
// typed cell to ever worry about here either -- every value this parser
// sees is always, unconditionally, plain text, read straight off the
// string with no Date/serial-number machinery involved at all, which is
// also why the old rawColumnValue()/`instanceof Date` workaround this
// comment used to describe is gone outright rather than kept around:
// with raw:true, a Date object can never reach this function in the
// first place, so there is nothing left for it to guard against.
function parseFlexibleDate(value: unknown): string | null {
  const text = String(value ?? '').trim();
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const [, y, mo, d] = m;
    return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [, mo, d, y] = m;
    return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return null;
}

export function buildSwitchoverPreview(csvText: string): SwitchoverImportPreview {
  const problems: string[] = [];
  const rowsOut: ParsedSwitchoverRow[] = [];
  const seenAt = new Map<string, number>();

  let sheet: XLSX.WorkSheet;
  try {
    // `raw: true`, never `cellDates: true` -- see this file's own
    // parseFlexibleDate() comment for the real, confirmed reason.
    const workbook = XLSX.read(csvText, { type: 'string', raw: true });
    sheet = workbook.Sheets[workbook.SheetNames[0]];
  } catch {
    return { rows: [], problems: ["Couldn't read this as a CSV."] };
  }
  if (!sheet) {
    return { rows: [], problems: ['No readable rows found.'] };
  }

  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  raw.forEach((r, index) => {
    const row = normalizeRow(r);
    const rowLabel = `Row ${index + 2}`; // +2: 1-indexed, plus the header row itself

    // A genuinely blank trailing row -- skipped, not even reported, same
    // convention scheduledWeekParser.ts already uses for an empty row.
    if (!row['email']) return;

    const email = row['email'].toLowerCase();

    const name = row['name'] ?? '';
    if (!name) problems.push(`${rowLabel} (${email}): no name given.`);

    const typeRaw = (row['type'] ?? '').toLowerCase();
    if (typeRaw !== 'monthly' && typeRaw !== 'class_pack') {
      problems.push(`${rowLabel} (${email}): type must be "monthly" or "class_pack", got "${row['type']}".`);
      return;
    }
    const type = typeRaw as SwitchoverType;

    let paidThrough: string | null = null;
    let discount: SwitchoverDiscount = 'none';
    let credits: number | null = null;

    if (type === 'monthly') {
      // With `raw: true` above, row['paid_through'] is always the exact
      // original text Doc typed/pasted -- never a Date object, never
      // sniffed or coerced in any way -- so reading it straight off the
      // already-normalized row is correct and safe.
      if (!row['paid_through']) {
        problems.push(`${rowLabel} (${email}): a monthly row needs a paid_through date.`);
      } else {
        paidThrough = parseFlexibleDate(row['paid_through']);
        if (!paidThrough) {
          problems.push(`${rowLabel} (${email}): "${row['paid_through']}" isn't a valid date. Use YYYY-MM-DD or M/D/YYYY.`);
        }
      }
      const discountRaw = (row['discount'] || 'none').toLowerCase();
      if (discountRaw !== 'none' && discountRaw !== 'family' && discountRaw !== 'hybrid') {
        problems.push(`${rowLabel} (${email}): discount must be "none", "family", or "hybrid", got "${row['discount']}".`);
      } else {
        discount = discountRaw as SwitchoverDiscount;
      }
    } else {
      if (!row['credits']) {
        problems.push(`${rowLabel} (${email}): a class_pack row needs a credits number.`);
      } else {
        const n = Number(row['credits']);
        if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n) {
          problems.push(`${rowLabel} (${email}): "${row['credits']}" isn't a whole number of credits.`);
        } else {
          credits = n;
        }
      }
    }

    const key = `${email}|${type}`;
    const parsedRow: ParsedSwitchoverRow = { email, name, type, paidThrough, discount, credits };
    const existingIndex = seenAt.get(key);
    if (existingIndex !== undefined) {
      problems.push(`${rowLabel} (${email}): a later row for this same email and type replaced an earlier one.`);
      rowsOut[existingIndex] = parsedRow;
    } else {
      seenAt.set(key, rowsOut.length);
      rowsOut.push(parsedRow);
    }
  });

  return { rows: rowsOut, problems };
}

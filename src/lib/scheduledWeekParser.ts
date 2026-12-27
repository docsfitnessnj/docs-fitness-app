import * as XLSX from 'xlsx';
import { ContentCowScoringType } from '../context/ContentLibraryContext';
import { ScheduledCowInput, ScheduledDayOfWeek, ScheduledWodInput } from '../context/ScheduledContentContext';
import { getWeekStart } from '../data/content';
import { hasWeekBlocks, parseWeekBlocks } from './weekBlockParser';

// Round 46, Part 4: parses an admin-uploaded .xlsx/.csv into the same
// {weekStartDate, wods, cow} shape ScheduledContentContext.importWeeks()
// already expects — a preview is built first (this module's own job),
// shown to the admin, and only THEIR explicit confirm actually writes
// anything (ScheduledWeekImportScreen.tsx's job).
//
// Round 95: Round 94's own AGENTS.md entry reported, but deliberately
// left untouched, a real bug here, identical in shape to one it had just
// fixed in switchoverParser.ts -- normalizeRow()'s eager String(v) call
// ran on EVERY cell, including a
// real Excel date-typed cell, before parseMDY() ever got a chance to see
// it; String(aRealDate) produces a garbled "Fri Jan 15 2027 00:00:00
// GMT+0000 ..." string that matches neither parseMDY's own regex nor its
// `instanceof Date` branch, so the row was unreadable and the whole
// import blocked -- not a wrong date, but an import that can't be done at
// all the moment a real spreadsheet app (which auto-formats a typed date
// as a real Date cell, exactly what Doc's own January import will do)
// is used. Fixed the same way, by reading the RAW cell value for a date
// column specifically (see rawColumnValue()), bypassing normalizeRow().
//
// A second, genuinely different bug was found and fixed in the same pass,
// confirmed directly with XLSX.write/XLSX.read round-trips across four
// real timezones (UTC, America/New_York, Asia/Tokyo, Pacific/Kiritimati --
// the last specifically chosen to be as far from UTC as a real timezone
// gets, in both directions): simply reading a SheetJS-produced JS Date
// object back out with `cellDates: true` is NOT reliably safe, because
// SheetJS's own CSV TEXT date-sniffing constructs that Date two genuinely
// different ways depending on which of the two documented formats the
// text matches -- an ISO string ("2027-01-15") is parsed UTC-anchored (JS
// itself defines a bare ISO date string that way), while an m/d/yyyy
// string ("1/15/2027") is parsed local-midnight-anchored (SheetJS's own
// internal date-code-to-Date conversion, confirmed by reading its source
// directly) -- and there is no single getter strategy (local or UTC) that
// recovers the right calendar date from BOTH shapes correctly in every
// timezone. Concretely: a real xlsx/csv .read() with cellDates:true, fed
// "2027-01-15" and read back with LOCAL getters, gives 2027-01-14 in any
// timezone behind UTC -- America/New_York included, this gym's own real
// timezone -- the exact "off by one day from timezone conversion" the
// brief warns against.
//
// The fix sidesteps the whole getter question: XLSX.read() below is
// called with `raw: true`, never `cellDates: true` -- "plaintext parsing
// will not parse values" is SheetJS's own documented meaning for that
// flag, confirmed directly to make EVERY CSV cell (date-shaped or not)
// come back as its exact original, untouched string, with zero sniffing
// of any kind, and confirmed to have NO effect on a real binary .xlsx
// file's own cells (those already carry an explicit, file-format-declared
// type, never "plaintext-sniffed" in the first place) -- a real xlsx date
// cell instead comes back as its bare Excel serial number (a pure day
// count since Excel's own epoch, with no timezone concept at all),
// decoded via XLSX.SSF.parse_date_code() -- confirmed, again across all
// four timezones, to give the exact right y/m/d every time, since it's
// pure arithmetic on numbers SheetJS itself already decoded, never a
// round trip through a JS Date object or any getter at all. A plain text
// date (the documented m/d/yyyy shape) is still read exactly as before --
// regex-matched straight off the string, never touching any Date/serial
// machinery either. See parseReleaseDateCell()'s own comment for the
// full y/m/d extraction, and rawColumnValue()'s for why it has to read
// the cell before normalizeRow() gets to it.

const DAY_MAP: Record<string, ScheduledDayOfWeek> = {
  MONDAY: 'mon',
  TUESDAY: 'tue',
  THURSDAY: 'thu',
  FRIDAY: 'fri',
};

const SCORING_MAP: Record<string, ContentCowScoringType> = {
  'FOR TIME': 'time',
  AMRAP: 'rounds_reps',
  EMOM: 'emom',
};

export type ParsedWeekPreview = {
  weekStartDate: number;
  wods: ScheduledWodInput[];
  cow: ScheduledCowInput | null;
  // The COW's scoring as Doc wrote it, for the preview.
  cowFormat?: string;
  // Human-readable issues specific to this one week: missing fields, a
  // duplicate day, a WOD dated Wednesday, no COW at all.
  problems: string[];
};

export type ImportPreview = {
  weeks: ParsedWeekPreview[];
  // Problems that don't belong to any one week — an unreadable file, a
  // sheet with no recognizable header row, a row whose date won't parse.
  globalProblems: string[];
  // Things left out that do not stop the rest from being saved.
  notices?: string[];
};

// Keys are normalized (trimmed, lowercased) so a header's exact casing or
// incidental whitespace in the uploaded file never matters.
function normalizeRow(row: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.trim().toLowerCase()] = v == null ? '' : String(v).trim();
  }
  return out;
}

// Finds a column's RAW, un-stringified, un-sniffed value by case-
// insensitive key match -- needed specifically for a date column (release
// date / week of), never any other column. Every other column here (day,
// workout name, format, movements, video url, notes, challenge name,
// scoring type, prescribed kettlebells, workout, how to score, finish
// note) is always genuinely plain text already, so normalizeRow()'s own
// eager String(v) is correct and harmless for them -- but for a date
// column it can run BEFORE this file's own date-decoding logic ever sees
// the real value, which is exactly the bug this round fixed (see this
// file's own top comment).
function rawColumnValue(row: Record<string, unknown>, key: string): unknown {
  for (const [k, v] of Object.entries(row)) {
    if (k.trim().toLowerCase() === key) return v;
  }
  return undefined;
}

// "11/10/2026" (the brief's own specified format, read directly off the
// raw string -- never touching any Date/serial machinery at all) or a
// real Excel date cell's own bare serial number (XLSX.read is called
// below with `raw: true`, never `cellDates: true`, specifically so a
// real date-typed cell always arrives here as this plain number, never a
// JS Date object -- see this file's own top comment for why a Date
// object is never trustworthy for this). XLSX.SSF.parse_date_code() is
// pure day-count arithmetic with no timezone concept involved at all,
// confirmed directly to give the exact right y/m/d in every real
// timezone tested, including ones many hours ahead of and behind UTC.
function parseReleaseDateCell(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const dc = XLSX.SSF.parse_date_code(value);
    if (!dc) return null;
    const date = new Date(dc.y, dc.m - 1, dc.d);
    return Number.isNaN(date.getTime()) ? null : date.getTime();
  }
  const text = String(value ?? '').trim();
  const m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, mo, d, y] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

// CHECKPOINT 6 TUNE UP 1: Doc's own optional override for the numbered-vs-
// bulleted movements list -- blank/missing means "let the automatic rule
// decide from Format" (null); YES/Y/TRUE/1 forces numbers on; NO/N/FALSE/0
// forces them off. Anything else non-blank is reported as a problem (so a
// typo is never silently misread one way or the other) and still falls
// back to automatic rather than guessing.
function parseNumberedListCell(raw: string, rowLabel: string, problems: string[]): boolean | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  if (['yes', 'y', 'true', '1'].includes(text)) return true;
  if (['no', 'n', 'false', '0'].includes(text)) return false;
  problems.push(`${rowLabel}: "${raw}" isn't a valid Numbered List value (use YES or NO). Left on automatic.`);
  return null;
}

function splitMovements(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

function findWeek(weeks: Map<number, ParsedWeekPreview>, weekStartDate: number): ParsedWeekPreview {
  let week = weeks.get(weekStartDate);
  if (!week) {
    week = { weekStartDate, wods: [], cow: null, problems: [] };
    weeks.set(weekStartDate, week);
  }
  return week;
}

function sheetHeaderKeys(sheet: XLSX.WorkSheet): string[] {
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rows.length === 0) return [];
  return Object.keys(rows[0]).map((k) => k.trim().toLowerCase());
}

function isWodSheet(keys: string[]): boolean {
  return keys.includes('day') && keys.includes('workout name');
}

function isCowSheet(keys: string[]): boolean {
  return keys.includes('challenge name');
}

function parseWodSheet(sheet: XLSX.WorkSheet, weeks: Map<number, ParsedWeekPreview>, globalProblems: string[]) {
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  const seenDayPerWeek = new Set<string>();

  rows.forEach((raw, index) => {
    const row = normalizeRow(raw);
    const rowLabel = `WODs row ${index + 2}`; // +2: 1-indexed, plus the header row itself

    // Skip rows with empty Workout name, per the brief — not even reported
    // as a problem, since a genuinely blank trailing row is expected.
    if (!row['workout name']) return;

    // The RAW value, read before normalizeRow()'s own String(v) call --
    // see this file's own top comment and rawColumnValue()'s own comment
    // for why that distinction matters for a date column specifically.
    const releaseDateMs = parseReleaseDateCell(rawColumnValue(raw, 'release date'));
    if (releaseDateMs == null) {
      globalProblems.push(`${rowLabel}: "${row['release date']}" isn't a valid m/d/yyyy date.`);
      return;
    }

    const dayKey = (row['day'] ?? '').toUpperCase();
    const dayOfWeek = DAY_MAP[dayKey];
    if (!dayOfWeek) {
      globalProblems.push(`${rowLabel}: "${row['day']}" isn't MONDAY, TUESDAY, THURSDAY, or FRIDAY.`);
      return;
    }

    const weekStartDate = getWeekStart(new Date(releaseDateMs)).getTime();
    const week = findWeek(weeks, weekStartDate);

    const dedupeKey = `${weekStartDate}-${dayOfWeek}`;
    if (seenDayPerWeek.has(dedupeKey)) {
      week.problems.push(`Two WODs both dated ${dayKey} this week. Only the first was kept.`);
      return;
    }
    seenDayPerWeek.add(dedupeKey);

    // A real calendar weekday check: the literal Release date given must
    // actually fall on the day named in Day — a mismatch is exactly the
    // kind of data-entry slip the preview is for catching before it's
    // too late, rather than silently trusting whichever one is "more
    // official."
    const actualWeekday = new Date(releaseDateMs).getDay();
    const expectedWeekday = { mon: 1, tue: 2, thu: 4, fri: 5 }[dayOfWeek];
    if (actualWeekday !== expectedWeekday) {
      week.problems.push(`${row['workout name']}: Release date ${row['release date']} isn't actually a ${dayKey}.`);
    }

    if (!row['format']) week.problems.push(`${row['workout name']}: no Format given.`);
    if (!row['movements']) week.problems.push(`${row['workout name']}: no Movements given.`);

    week.wods.push({
      dayOfWeek,
      name: row['workout name'],
      format: row['format'] ?? '',
      formatDescription: row['format description'] ?? '',
      movements: splitMovements(row['movements'] ?? ''),
      videoUrl: row['video url'] ?? '',
      notes: row['notes'] ?? '',
      numberedList: parseNumberedListCell(row['numbered list'] ?? '', rowLabel, week.problems),
    });
  });
}

function parseCowSheet(sheet: XLSX.WorkSheet, weeks: Map<number, ParsedWeekPreview>, globalProblems: string[]) {
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  rows.forEach((raw, index) => {
    const row = normalizeRow(raw);
    const rowLabel = `COWs row ${index + 2}`;

    if (!row['challenge name']) return;

    // Same raw-value read as the WODs sheet above, and for the identical
    // reason.
    const weekOfMs = parseReleaseDateCell(rawColumnValue(raw, 'week of'));
    if (weekOfMs == null) {
      globalProblems.push(`${rowLabel}: "${row['week of']}" isn't a valid m/d/yyyy date.`);
      return;
    }

    const scoringKey = (row['scoring type'] ?? '').toUpperCase();
    const scoringType = SCORING_MAP[scoringKey];
    if (!scoringType) {
      globalProblems.push(`${rowLabel}: "${row['scoring type']}" isn't FOR TIME, AMRAP, or EMOM.`);
      return;
    }

    const weekStartDate = getWeekStart(new Date(weekOfMs)).getTime();
    const week = findWeek(weeks, weekStartDate);

    if (week.cow) {
      week.problems.push(`Two COWs both given for this same week. Only the first was kept.`);
      return;
    }

    week.cow = {
      name: row['challenge name'],
      videoUrl: row['video url'] ?? '',
      scoringType,
      // FIX ROUND: the columns were renamed WORKOUT / HOW TO SCORE (member
      // and admin facing) -- the parser still accepts the old "The Work" /
      // "The Catch" header names too, so a sheet built before this round
      // still imports correctly, with no re-export needed.
      kettlebells: row['prescribed kettlebells'] || undefined,
      theWork: row['workout'] || row['the work'] || undefined,
      theCatch: row['how to score'] || row['the catch'] || undefined,
      finishNote: row['finish note'] || undefined,
    };
  });
}

export function buildImportPreview(fileBytes: ArrayBuffer): ImportPreview {
  const globalProblems: string[] = [];
  const weeks = new Map<number, ParsedWeekPreview>();

  let workbook: XLSX.WorkBook;
  try {
    // `raw: true`, never `cellDates: true` -- see this file's own top
    // comment for the real, confirmed reason: a real binary .xlsx date
    // cell is unaffected either way (it comes through as its own bare
    // Excel serial number, decoded TZ-safely by parseReleaseDateCell()),
    // but a CSV text date cell is only ever TZ-safe this way.
    workbook = XLSX.read(fileBytes, { type: 'array', raw: true, cellNF: true });
  } catch {
    return { weeks: [], globalProblems: ["Couldn't read this file. Is it a real .xlsx or .csv?"] };
  }

  // Doc's own layout. The two plain tables below are the older one, still read.
  if (hasWeekBlocks(workbook)) return parseWeekBlocks(workbook);

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const keys = sheetHeaderKeys(sheet);
    if (isWodSheet(keys)) {
      parseWodSheet(sheet, weeks, globalProblems);
    } else if (isCowSheet(keys)) {
      parseCowSheet(sheet, weeks, globalProblems);
    } else if (keys.length > 0) {
      globalProblems.push(`Sheet "${sheetName}" doesn't look like either a WODs or a COWs sheet, so it was skipped.`);
    }
  }

  // A week with no COW at all, and a week with a WOD mistakenly landing on
  // Wednesday, are both explicitly called out by the brief as problems to
  // surface — the Wednesday case can only happen if a WOD row's own Day
  // column is somehow Wednesday, which DAY_MAP already refuses to parse at
  // all (only MON/TUE/THU/FRI are valid), so that case is already caught
  // above as a per-row "isn't MONDAY/TUESDAY/THURSDAY/FRIDAY" problem; the
  // no-COW case is checked here, once, per week.
  for (const week of weeks.values()) {
    if (!week.cow) week.problems.push('No COW given for this week.');
  }

  return {
    weeks: Array.from(weeks.values()).sort((a, b) => a.weekStartDate - b.weekStartDate),
    globalProblems,
  };
}

import * as XLSX from 'xlsx';
import type { ContentCowScoringType } from '../context/ContentLibraryContext';
import type { ScheduledDayOfWeek } from '../context/ScheduledContentContext';
import type { ImportPreview, ParsedWeekPreview } from './scheduledWeekParser';

// Reads the spreadsheet Doc writes his programming in. Each week is a block:
//   A: WEEK OF MONDAY JANUARY 25
//   B to F: MONDAY 1/25, TUESDAY 1/26, WEDNESDAY 1/27 · COW DAY, ...
//   then rows named in column A: WORKOUT NAME, FORMAT, MOVEMENTS, ...
// Monday, Tuesday, Thursday and Friday are workouts. Wednesday is the COW.
// Whatever is in a cell is kept exactly as written.

type Field = 'name' | 'format' | 'description' | 'moves' | 'catch' | 'finish' | 'video' | 'notes';
type Day = ScheduledDayOfWeek | 'wed';

const DAYS: [RegExp, Day | null, string][] = [
  [/^MON/, 'mon', 'MONDAY'],
  [/^TUE/, 'tue', 'TUESDAY'],
  [/^WED/, 'wed', 'WEDNESDAY'],
  [/^THU/, 'thu', 'THURSDAY'],
  [/^FRI/, 'fri', 'FRIDAY'],
  [/^SAT/, null, 'SATURDAY'],
  [/^SUN/, null, 'SUNDAY'],
];
const DAY_OFFSET: Record<Day, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4 };
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
// The longer names first: FORMAT DESCRIPTION also starts with FORMAT.
const FIELDS: [RegExp, Field][] = [
  [/^(FORMAT DESC|PRESCRIBED|DESCRIPTION)/, 'description'],
  [/^(WORKOUT NAME|CHALLENGE)/, 'name'],
  [/^(FORMAT|SCORING)/, 'format'],
  [/^(MOVEMENT|THE WORK|WORKOUT)/, 'moves'],
  [/^(THE CATCH|HOW TO SCORE)/, 'catch'],
  [/^FINISH/, 'finish'],
  [/^VIDEO/, 'video'],
  [/^NOTE/, 'notes'],
];

const WEEK_TITLE = /^\s*WEEK\s+OF\b/i;

const lines = (text: string) => text.split(/\r\n|\r|\n/).filter((l) => l.trim());
// Blank lines around the text go; everything inside it stays.
const block = (text: string) => text.replace(/\r\n?/g, '\n').replace(/^(\s*\n)+|\s+$/g, '');
const label = (text: string) => text.trim().toUpperCase().replace(/\s+/g, ' ');

function dayOf(cell: XLSX.CellObject | undefined): (typeof DAYS)[number] | undefined {
  if (!cell) return undefined;
  // A real date cell only shows its weekday through its format.
  if (cell.t === 'n') {
    const d = XLSX.SSF.parse_date_code(cell.v as number);
    return d ? DAYS[(new Date(d.y, d.m - 1, d.d).getDay() + 6) % 7] : undefined;
  }
  const text = label(String(cell.v ?? ''));
  return DAYS.find(([match]) => match.test(text));
}

// The title has no year, so it is the year in which that date falls within
// about six months of today. Null when it cannot be read or is not a Monday
// there, so a mistyped date is reported and never lands in another year.
export function mondayFromTitle(title: string, now = new Date()): number | null {
  const text = title.split('·')[0].toUpperCase();
  const written = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  const named = text.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?\s+(\d{1,2})(?:ST|ND|RD|TH)?\b(?:,?\s+(\d{4}))?/);
  if (!written && !named) return null;
  const month = named ? MONTHS.indexOf(named[1]) : Number(written![1]) - 1;
  const day = Number(named ? named[2] : written![2]);
  const year = Number(named ? named[3] : written![3]) || 0;
  const years = year ? [year < 100 ? 2000 + year : year] : [0, 1, -1].map((n) => now.getFullYear() + n);
  const mondays = years
    .map((y) => new Date(y, month, day))
    .filter((d) => d.getMonth() === month && d.getDate() === day && d.getDay() === 1 && (year || Math.abs(d.getTime() - now.getTime()) < 184 * 86400000))
    .map((d) => d.getTime())
    .sort((a, b) => Math.abs(a - now.getTime()) - Math.abs(b - now.getTime()));
  return mondays[0] ?? null;
}

const BARE_SCORING = /^(FOR TIME|TIME|AMRAP|AMQRAP|EMOM|ROUNDS?( (AND|&|\+) REPS)?)$/i;

function scoringOf(text: string): ContentCowScoringType | null {
  const t = text.toUpperCase();
  if (/AMQ?RAP|AS MANY/.test(t)) return 'rounds_reps';
  if (/EMOM|EVERY MINUTE/.test(t)) return 'emom';
  if (/TIME/.test(t)) return 'time';
  if (/ROUND|REPS/.test(t)) return 'rounds_reps';
  return null;
}

export function hasWeekBlocks(workbook: XLSX.WorkBook): boolean {
  return workbook.SheetNames.some((name) =>
    Object.entries(workbook.Sheets[name]).some(([at, cell]) => /^A\d+$/.test(at) && WEEK_TITLE.test(String(cell.v ?? '')))
  );
}

export function parseWeekBlocks(workbook: XLSX.WorkBook): ImportPreview {
  const weeks: ParsedWeekPreview[] = [];
  const globalProblems: string[] = [];
  const notices: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const at = (r: number, c: number) => sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
    const text = (r: number, c: number): string => {
      const cell = at(r, c);
      if (!cell || cell.v == null) return '';
      return cell.t === 'n' ? cell.w ?? String(cell.v) : String(cell.v);
    };

    const starts: number[] = [];
    for (let r = range.s.r; r <= range.e.r; r++) if (WEEK_TITLE.test(text(r, 0))) starts.push(r);

    starts.forEach((start, i) => {
      const end = starts[i + 1] ?? range.e.r + 1;
      const title = text(start, 0).trim();
      const monday = mondayFromTitle(title);
      if (monday == null) {
        globalProblems.push(`Row ${start + 1}: could not read a Monday date from "${title}".`);
        return;
      }
      const problems: string[] = [];

      let header = start;
      while (header < end && ![1, 2, 3, 4, 5].some((c) => dayOf(at(header, c)))) header++;
      if (header === end) {
        globalProblems.push(`${title}: could not find the row with the days of the week.`);
        return;
      }

      // Which row holds what. A row without a name, or with one this does not
      // know, is reported rather than guessed at.
      const rows: Partial<Record<Field, number>> = {};
      for (let r = header + 1; r < end; r++) {
        const rowLabel = label(text(r, 0));
        const field = FIELDS.find(([match]) => match.test(rowLabel))?.[1];
        if (field && rows[field] == null) rows[field] = r;
        else if ([1, 2, 3, 4, 5].some((c) => text(r, c).trim())) {
          problems.push(`Row ${r + 1}${rowLabel ? ` (${text(r, 0).trim()})` : ''} could not be read and was left out.`);
        }
      }
      if (rows.name == null) {
        globalProblems.push(`${title}: could not find the WORKOUT NAME row.`);
        return;
      }

      const week: ParsedWeekPreview = { weekStartDate: monday, wods: [], cow: null, problems };
      const seen = new Set<Day>();
      for (let c = 1; c <= range.e.c; c++) {
        const get = (field: Field) => (rows[field] == null ? '' : text(rows[field]!, c));
        const name = get('name').trim();
        const found = dayOf(at(header, c));
        const day = found?.[1];
        const dayName = found?.[2] ?? `Column ${XLSX.utils.encode_col(c)}`;
        if (!name) {
          if (day && (get('moves').trim() || get('format').trim())) problems.push(`${dayName} has no workout name, so it was left out.`);
          continue;
        }
        if (!day || seen.has(day)) {
          problems.push(`${dayName}: "${name}" was left out. ${day ? 'That day is already filled.' : 'Weeks run Monday to Friday.'}`);
          continue;
        }
        seen.add(day);

        const written = text(header, c).match(/(\d{1,2})\/(\d{1,2})/);
        const date = new Date(monday);
        date.setDate(date.getDate() + DAY_OFFSET[day]);
        if (at(header, c)?.t !== 'n' && written && (Number(written[1]) !== date.getMonth() + 1 || Number(written[2]) !== date.getDate())) {
          problems.push(`${dayName} says ${written[0]}, but in this week it is ${date.getMonth() + 1}/${date.getDate()}. It is saved as ${date.getMonth() + 1}/${date.getDate()}.`);
        }
        // A ladder like 10-8 typed into a plain cell can be turned into a date.
        for (const field of ['format', 'description', 'moves', 'catch', 'finish', 'notes'] as Field[]) {
          const cell = rows[field] == null ? undefined : at(rows[field]!, c);
          if (cell?.t === 'n' && cell.z && XLSX.SSF.is_date(String(cell.z))) {
            problems.push(`${dayName}: the spreadsheet turned row ${rows[field]! + 1} into a date (${cell.w}). Check it before saving.`);
          }
        }

        const videoCell = rows.video == null ? undefined : at(rows.video, c);
        const shown = get('video').trim();
        const videoUrl = /^https?:/i.test(shown) ? shown : videoCell?.l?.Target ?? shown;
        if (videoUrl && !/^https?:/i.test(videoUrl)) problems.push(`${dayName}: "${videoUrl}" is not a video link.`);
        if (!get('moves').trim()) problems.push(`${dayName}: ${day === 'wed' ? 'THE WORK' : 'MOVEMENTS'} is empty.`);

        if (day === 'wed') {
          const format = get('format').trim();
          const scoringType = scoringOf(format);
          if (!scoringType) {
            problems.push(`WEDNESDAY: could not read the scoring type${format ? ` "${format}"` : ''}. It is set to FOR TIME.`);
          }
          // Members see how it is scored, not this cell, so a time cap written
          // here has to be in THE WORK as well.
          if (scoringType && !BARE_SCORING.test(format) && !get('moves').toUpperCase().includes(format.toUpperCase())) {
            problems.push(`WEDNESDAY: members do not see "${format}" itself. Put it in THE WORK too if they need it.`);
          }
          if (get('notes').trim()) problems.push('WEDNESDAY: a COW has no notes, so NOTES was left out.');
          week.cow = {
            name,
            videoUrl,
            scoringType: scoringType ?? 'time',
            kettlebells: block(get('description')) || undefined,
            theWork: block(get('moves')) || undefined,
            theCatch: block(get('catch')) || undefined,
            finishNote: block(get('finish')) || undefined,
          };
          week.cowFormat = format;
        } else {
          if (!get('format').trim()) problems.push(`${dayName}: FORMAT is empty.`);
          for (const field of ['catch', 'finish'] as Field[]) {
            if (get(field).trim()) problems.push(`${dayName}: ${field === 'catch' ? 'THE CATCH' : 'FINISH NOTE'} is only for the COW, so it was left out.`);
          }
          week.wods.push({
            dayOfWeek: day,
            name,
            format: get('format').trim(),
            formatDescription: block(get('description')),
            movements: lines(get('moves')),
            videoUrl,
            notes: block(get('notes')),
            numberedList: null,
          });
        }
      }

      if (week.wods.length === 0 && !week.cow) {
        notices.push(`${title} has no workouts, so it was left out.`, ...problems);
      } else if (weeks.some((w) => w.weekStartDate === monday)) {
        globalProblems.push(`${title} is in the file twice.`);
      } else {
        weeks.push(week);
      }
    });
  }

  weeks.sort((a, b) => a.weekStartDate - b.weekStartDate);
  return { weeks, globalProblems, notices };
}

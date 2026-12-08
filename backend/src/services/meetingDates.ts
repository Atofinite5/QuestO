import { addDays, asIsoDate, dayNumber, weekdayOf } from './handoverPlanner.js';

/**
 * Turns the words used about timing ("by Friday", "next week", "Dec 18") into a date, relative to the day of the
 * meeting. Done in code so it is predictable: the model only reports the words. Returns '' when there is no
 * confident answer, and never a date before the meeting.
 */

const DAYS: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
};
const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const WORD_NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, couple: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };

const dayPattern = Object.keys(DAYS).sort((a, b) => b.length - a.length).join('|');
const monthPattern = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');

const pad = (n: number) => String(n).padStart(2, '0');

function validDate(y: number, m: number, d: number): string {
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  return asIsoDate(iso) || '';
}

/** The Monday of the week after the one `base` is in (Monday to Sunday weeks). */
function nextMonday(base: string): string {
  const wd = weekdayOf(base);
  return addDays(base, ((8 - wd) % 7) || 7);
}

function lastDayOfMonth(base: string): string {
  const [y, m] = base.split('-').map(Number);
  return validDate(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());
}

export function parseDue(textRaw: string, base: string): string {
  const baseDate = asIsoDate(base);
  let text = String(textRaw || '').toLowerCase().replace(/[,]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!baseDate || !text) return '';
  // "EOD" and "end of day" are only a time of day: "EOD Friday" is Friday. Alone they mean today.
  const hasEod = /\b(eod|cob|end of (?:the )?day|by end of day)\b/.test(text);
  text = text.replace(/\b(eod|cob|by end of day|end of (?:the )?day)\b/g, ' ').replace(/\s+/g, ' ').trim();
  // Backward references ("last Friday", "last week") are not deadlines.
  text = text.replace(new RegExp(`\\blast (?:${dayPattern}|week|month|year|night|time)\\b`, 'g'), ' ');
  const hits: Array<{ index: number; date: string }> = [];
  const add = (m: RegExpExecArray | null, date: string) => {
    if (m && date) hits.push({ index: m.index, date });
  };

  add(/\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text), (() => {
    const m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
    return m ? validDate(Number(m[1]), Number(m[2]), Number(m[3])) : '';
  })());
  add(/\b(today|tonight)\b/.exec(text), baseDate);
  add(/\bday after tomorrow\b/.exec(text), addDays(baseDate, 2));
  add(/\b(tomorrow|tmrw)\b/.exec(text), /day after tomorrow/.test(text) ? '' : addDays(baseDate, 1));

  const inN = /\bin (an?|\d{1,3}|one|two|three|four|five|six|seven|ten|a couple of|couple of) ?(day|days|week|weeks)\b/.exec(text);
  if (inN) {
    const word = inN[1].replace(/ of$/, '').replace(/^a couple$/, 'couple');
    const n = /^\d+$/.test(word) ? Number(word) : WORD_NUMBERS[word] ?? 0;
    if (n > 0 && n <= 120) add(inN, addDays(baseDate, inN[2].startsWith('week') ? n * 7 : n));
  }

  // "Friday next week": that weekday of next week. The words are then used up so they are not read again below.
  const dayNextWeek = new RegExp(`\\b(${dayPattern}) (?:of )?next week\\b`).exec(text);
  if (dayNextWeek) {
    add(dayNextWeek, addDays(nextMonday(baseDate), (DAYS[dayNextWeek[1]] + 6) % 7));
    text = text.slice(0, dayNextWeek.index) + ' '.repeat(dayNextWeek[0].length) + text.slice(dayNextWeek.index + dayNextWeek[0].length);
  }
  add(/\bnext week\b/.exec(text), addDays(nextMonday(baseDate), 4));
  const wd = weekdayOf(baseDate);
  add(/\b(end of (?:the |this )?week|eow|this week)\b/.exec(text), addDays(baseDate, wd === 0 ? 5 : wd === 6 ? 6 : 5 - wd));
  add(/\b(end of (?:the |this )?month|eom)\b/.exec(text), lastDayOfMonth(baseDate));

  const nextDay = new RegExp(`\\bnext (${dayPattern})\\b`).exec(text);
  if (nextDay) add(nextDay, addDays(nextMonday(baseDate), (DAYS[nextDay[1]] + 6) % 7));

  const plainDay = new RegExp(`\\b(?:(this|coming) )?(${dayPattern})\\b`).exec(text);
  if (plainDay && !/\bnext (?:\w+ )?$/.test(text.slice(0, plainDay.index + 5)) && !nextDay) {
    const target = DAYS[plainDay[2]];
    let delta = (target - wd + 7) % 7;
    if (delta === 0 && plainDay[1] !== 'this') delta = 7;
    add(plainDay, addDays(baseDate, delta));
  }

  const year = Number(baseDate.slice(0, 4));
  const monthDay = new RegExp(`\\b(${monthPattern})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))?\\b`).exec(text);
  const dayMonth = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${monthPattern})\\b\\.?(?: (\\d{4}))?`).exec(text);
  for (const m of [monthDay, dayMonth]) {
    if (!m) continue;
    const month = MONTHS[monthDay === m ? m[1] : m[2]];
    const dom = Number(monthDay === m ? m[2] : m[1]);
    const given = m[3] ? Number(m[3]) : 0;
    let date = validDate(given || year, month, dom);
    if (!given && (!date || dayNumber(date) < dayNumber(baseDate))) {
      // This year's date is invalid (Feb 29) or already past: the next year it exists in.
      date = '';
      for (let y = year; y <= year + 4 && !date; y += 1) {
        const cand = validDate(y, month, dom);
        if (cand && dayNumber(cand) >= dayNumber(baseDate)) date = cand;
      }
    }
    add(m, date);
  }

  const dom = /\bthe (\d{1,2})(?:st|nd|rd|th)\b/.exec(text);
  if (dom && !monthDay && !dayMonth) {
    const d = Number(dom[1]);
    const [y, mo] = baseDate.split('-').map(Number);
    let date = '';
    for (let k = 0; k < 14 && !date; k += 1) {
      const cand = validDate(y + Math.floor((mo - 1 + k) / 12), ((mo - 1 + k) % 12) + 1, d);
      if (cand && dayNumber(cand) >= dayNumber(baseDate)) date = cand;
    }
    add(dom, date);
  }

  if (hasEod && hits.length === 0) hits.push({ index: 0, date: baseDate });
  const valid = hits.filter((h) => dayNumber(h.date) >= dayNumber(baseDate) && dayNumber(h.date) - dayNumber(baseDate) <= 400);
  valid.sort((a, b) => a.index - b.index);
  return valid[0]?.date || '';
}

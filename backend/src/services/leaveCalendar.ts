import { LeaveRecord, MeetingRecord } from '../store/memoryStore.js';
import { addDays, asIsoDate, dayNumber } from './handoverPlanner.js';
import { ConflictingMeeting } from './leaveRebalanceStore.js';

/** Out-of-office calendar block for an approved leave, and the meetings it collides with. */

const ORGANIZER = 'team@questo.sbs';

function icsText(value: unknown): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/** RFC 5545 line folding by UTF-8 octets (max 75 per line), never splitting a character. */
function fold(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > limit) {
      out.push(current);
      current = ' ';
      bytes = 1;
      limit = 75;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out;
}

/** A parameter value (such as CN) with a comma, semicolon or colon must be double-quoted; quotes and control characters cannot appear. */
function icsParam(value: unknown): string {
  const clean = String(value ?? '').replace(/[\u0000-\u001f\u007f"]/g, ' ').replace(/\s+/g, ' ').trim();
  return /[,;:]/.test(clean) ? `"${clean}"` : clean;
}

const compact = (isoDate: string) => isoDate.replace(/-/g, '');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

/**
 * All-day event that shows the person as out of office.
 * REQUEST adds it to their calendar; CANCEL (same UID, higher SEQUENCE) removes it again.
 * The text is neutral on purpose: it never names the leave type or reason.
 */
export function buildLeaveIcs(
  leave: Pick<LeaveRecord, 'leaveId' | 'employeeEmail' | 'employeeName' | 'startDate' | 'endDate'>,
  opts: { method: 'REQUEST' | 'CANCEL'; sequence?: number; now?: Date }
): string | null {
  const start = asIsoDate(leave.startDate);
  const end = asIsoDate(leave.endDate);
  if (!start || !end || dayNumber(end) < dayNumber(start)) return null;
  const uid = `leave-${String(leave.leaveId).replace(/[^A-Za-z0-9_.-]/g, '')}@questo.sbs`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Questo//Leave Calendar Block//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${opts.method}`,
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp(opts.now || new Date())}`,
    `SEQUENCE:${opts.sequence ?? (opts.method === 'CANCEL' ? 1 : 0)}`,
    `DTSTART;VALUE=DATE:${compact(start)}`,
    `DTEND;VALUE=DATE:${compact(addDays(end, 1))}`,
    'SUMMARY:Out of office',
    `DESCRIPTION:${icsText('Out of office (approved in QuestO). Quests have been handed over to teammates.')}`,
    `ORGANIZER;CN=QuestO:mailto:${ORGANIZER}`,
    `ATTENDEE;CN=${icsParam(leave.employeeName)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${String(leave.employeeEmail).trim()}`,
    'TRANSP:OPAQUE',
    'X-MICROSOFT-CDO-BUSYSTATUS:OOF',
    'X-MICROSOFT-CDO-ALLDAYEVENT:TRUE',
    `STATUS:${opts.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.flatMap(fold).join('\r\n')}\r\n`;
}

/**
 * Scheduled meetings that fall inside the leave and include the person.
 * Compares the date part of `scheduledAt` as written, so it does not depend on the server's time zone.
 */
export function findMeetingConflicts(
  meetings: MeetingRecord[],
  email: string,
  windowStart: string,
  windowEnd: string
): ConflictingMeeting[] {
  const low = email.toLowerCase();
  const out: ConflictingMeeting[] = [];
  for (const m of meetings) {
    if (m.status !== 'Scheduled') continue;
    if (!(m.attendees || []).some((a) => String(a).toLowerCase() === low)) continue;
    const date = asIsoDate(m.scheduledAt);
    if (!date || date < windowStart || date > windowEnd) continue;
    out.push({ meetingId: m.meetingId, title: m.title, scheduledAt: m.scheduledAt, organizer: String(m.createdBy || '').toLowerCase() });
  }
  return out.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

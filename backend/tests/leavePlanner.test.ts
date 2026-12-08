/** Pure-logic tests for leave rebalancing: the handover planner, streak freezing and the out-of-office calendar block. */
import { describe, expect, test } from 'bun:test';
import type { LeaveRecord, MeetingRecord, TaskRecord } from '../src/store/memoryStore.js';
import { addDays, asIsoDate, buildHandoverItems, countWorkdays, PlannerMember } from '../src/services/handoverPlanner.js';
import { buildLeaveIcs, findMeetingConflicts } from '../src/services/leaveCalendar.js';
import { displayedStreak, previousCountableDay, recordStandupDate } from '../src/services/streakService.js';

const WORKDAYS = [1, 2, 3, 4, 5];
// 2026-12-15 is a Tuesday; the leave runs Tue to Thu.
const LEAVE = { leaveId: 'LVE-1', employeeEmail: 'ann@t.io', employeeName: 'Ann', startDate: '2026-12-15', endDate: '2026-12-17' };

const member = (email: string, role = 'DEVELOPER', extra: Partial<PlannerMember> = {}): PlannerMember => ({
  email, name: email.split('@')[0][0].toUpperCase() + email.split('@')[0].slice(1), role, status: 'Active', deliveryReliability: 90, ...extra,
});
let n = 0;
const task = (over: Partial<TaskRecord>): TaskRecord => ({
  taskId: `QST-${++n}`, title: 'Task', description: '', assignee: 'Ann', assigneeEmail: 'ann@t.io', priority: 'P2 - Medium', status: 'In Progress',
  xpBounty: 30, createdAt: '2026-12-01 10:00:00', deadline: '', tags: [], ...over,
});
const leaveRec = (over: Partial<LeaveRecord>): LeaveRecord => ({
  leaveId: 'LVE-X', employeeEmail: 'x@t.io', employeeName: 'X', leaveType: 'PTO', startDate: '2026-12-15', endDate: '2026-12-17', daysCount: 3, reason: '',
  status: 'Approved', streakProtected: true, tasksRescheduled: 0, submittedAt: '', ...over,
});
const plan = (tasks: TaskRecord[], members: PlannerMember[], leaves: LeaveRecord[] = [], leave = LEAVE, role = 'DEVELOPER') =>
  buildHandoverItems({ leave, employeeRole: role, tasks, members, leaves, workdays: WORKDAYS });
const byId = (out: ReturnType<typeof plan>, id: string) => out.items.find((i) => i.taskId === id)!;

describe('dates', () => {
  test('asIsoDate accepts real dates only', () => {
    expect(asIsoDate('2026-12-15')).toBe('2026-12-15');
    expect(asIsoDate('2026-12-15T10:00:00Z')).toBe('2026-12-15');
    expect(asIsoDate('2026-02-30')).toBeNull();
    expect(asIsoDate('15/12/2026')).toBeNull();
    expect(asIsoDate('')).toBeNull();
  });
  test('countWorkdays skips weekends', () => {
    expect(countWorkdays('2026-12-11', '2026-12-14', WORKDAYS)).toBe(2); // Fri + Mon
    expect(countWorkdays('2026-12-12', '2026-12-13', WORKDAYS)).toBe(0);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('planner: which quests need cover', () => {
  const team = [member('bo@t.io'), member('cy@t.io')];
  test('P0 and P1 always move; P3 with no deadline stays', () => {
    const t0 = task({ priority: 'P0 - Blocker' }), t1 = task({ priority: 'P1 - High' }), t3 = task({ priority: 'P3 - Low' });
    const out = plan([t0, t1, t3], team);
    expect(byId(out, t0.taskId).decision).toBe('reassign');
    expect(byId(out, t1.taskId).decision).toBe('reassign');
    expect(byId(out, t3.taskId).decision).toBe('keep');
  });
  test('deadline pressure: inside the window or up to 2 days after it moves; later stays', () => {
    const inside = task({ deadline: '2026-12-16' }), edge = task({ deadline: '2026-12-19' }), later = task({ deadline: '2026-12-20' }), overdue = task({ deadline: '2026-12-01' });
    const out = plan([inside, edge, later, overdue], team);
    expect(byId(out, inside.taskId).decision).toBe('reassign');
    expect(byId(out, edge.taskId).decision).toBe('reassign');
    expect(byId(out, later.taskId).decision).toBe('keep');
    expect(byId(out, overdue.taskId).decision).toBe('reassign');
    expect(byId(out, overdue.taskId).reason).toContain('overdue');
  });
  test('long leave (5+ working days) moves in-flight work even without a deadline; short leave does not', () => {
    const t = task({ status: 'In Progress' }), backlog = task({ status: 'Backlog' });
    const long = plan([t, backlog], team, [], { ...LEAVE, startDate: '2026-12-14', endDate: '2026-12-18' });
    expect(byId(long, t.taskId).decision).toBe('reassign');
    expect(byId(long, backlog.taskId).decision).toBe('keep');
    expect(byId(plan([t], team), t.taskId).decision).toBe('keep');
  });
  test('a leave over a weekend covers no working days: nothing moves, even P0', () => {
    const t = task({ priority: 'P0 - Blocker' });
    const out = plan([t], team, [], { ...LEAVE, startDate: '2026-12-12', endDate: '2026-12-13' });
    expect(out.workdaysOff).toBe(0);
    expect(byId(out, t.taskId).decision).toBe('keep');
  });
  test('only the employee\'s own open quests are considered', () => {
    const mine = task({ priority: 'P0 - Blocker' }), done = task({ priority: 'P0 - Blocker', status: 'Done' });
    const other = task({ priority: 'P0 - Blocker', assignee: 'Bo', assigneeEmail: 'bo@t.io' });
    const out = plan([mine, done, other], team);
    expect(out.items.map((i) => i.taskId)).toEqual([mine.taskId]);
  });
});

describe('planner: who takes it', () => {
  test('lightest load wins and the work is spread, not piled on one person', () => {
    const a = task({ priority: 'P1 - High' }), b = task({ priority: 'P1 - High' }), c = task({ priority: 'P1 - High' });
    const bo = task({ assignee: 'Bo', assigneeEmail: 'bo@t.io', priority: 'P2 - Medium' });
    const out = plan([a, b, c, bo], [member('bo@t.io'), member('cy@t.io')]);
    const owners = out.items.map((i) => i.proposed!.email);
    expect(owners[0]).toBe('cy@t.io'); // cy is idle, bo already carries work
    expect(new Set(owners).size).toBe(2); // and bo gets a share once cy has taken on more
  });
  test('repo familiarity outweighs a slightly higher load', () => {
    const t = task({ priority: 'P1 - High', repo: 'acme/api' });
    const boHistory = task({ assignee: 'Bo', assigneeEmail: 'bo@t.io', repo: 'acme/api', status: 'Done' });
    const boOpen = task({ assignee: 'Bo', assigneeEmail: 'bo@t.io', priority: 'P3 - Low' });
    const out = plan([t, boHistory, boOpen], [member('bo@t.io'), member('cy@t.io')]);
    expect(byId(out, t.taskId).proposed!.email).toBe('bo@t.io');
    expect(byId(out, t.taskId).proposed!.reasons.join(' ')).toContain('Already works in acme/api');
  });
  test('interns never get P0/P1 but can take P3 work; leaders and other kinds of work are not in the pool', () => {
    const urgent = task({ priority: 'P1 - High' }), low = task({ priority: 'P2 - Medium', deadline: '2026-12-16' });
    const members = [member('in@t.io', 'INTERN'), member('mk@t.io', 'MARKETER'), member('boss@t.io', 'CEO'), member('tr@t.io', 'TRIAL_CANDIDATE'), member('su@t.io', 'SUPER_ADMIN')];
    const out = plan([urgent, low], members);
    expect(byId(out, urgent.taskId).decision).not.toBe('reassign');
    expect(byId(out, low.taskId).proposed!.email).toBe('in@t.io');
  });
  test('a teammate away for the whole leave is excluded; one away part of it is ranked lower', () => {
    const t = task({ priority: 'P1 - High' });
    const members = [member('bo@t.io'), member('cy@t.io'), member('di@t.io')];
    const leaves = [
      leaveRec({ employeeEmail: 'bo@t.io', startDate: '2026-12-14', endDate: '2026-12-18' }), // away all three days
      leaveRec({ leaveId: 'L2', employeeEmail: 'cy@t.io', startDate: '2026-12-17', endDate: '2026-12-17' }), // away the last day
      leaveRec({ leaveId: 'L3', employeeEmail: 'di@t.io', status: 'Pending', startDate: '2026-12-14', endDate: '2026-12-18' }), // not approved: ignored
    ];
    const out = plan([t], members, leaves);
    const item = byId(out, t.taskId);
    expect([item.proposed!.email, ...item.alternatives.map((a) => a.email)]).not.toContain('bo@t.io');
    expect(item.proposed!.email).toBe('di@t.io');
    expect(item.alternatives[0].email).toBe('cy@t.io');
    expect(item.alternatives[0].score).toBeLessThan(item.proposed!.score);
  });
  test('no eligible cover: urgent work is flagged for a lead, other dated work gets its deadline moved', () => {
    const urgent = task({ priority: 'P0 - Blocker' }), dated = task({ priority: 'P2 - Medium', deadline: '2026-12-16' }), undated = task({ priority: 'P2 - Medium' });
    const out = plan([urgent, dated, undated], []);
    expect(byId(out, urgent.taskId)).toMatchObject({ decision: 'keep', escalate: true });
    expect(byId(out, dated.taskId)).toMatchObject({ decision: 'extend', newDeadline: '2026-12-19' }); // +3 calendar days
    expect(byId(out, undated.taskId).decision).toBe('keep');
  });
  test('output is deterministic and ties break by email', () => {
    const t = task({ priority: 'P1 - High' });
    const members = [member('zed@t.io'), member('amy@t.io')];
    const a = plan([t], members), b = plan([t], [...members].reverse());
    expect(a).toEqual(b);
    expect(a.items[0].proposed!.email).toBe('amy@t.io');
  });
  test('inactive and on-leave team members are never proposed', () => {
    const t = task({ priority: 'P1 - High' });
    const out = plan([t], [member('bo@t.io', 'DEVELOPER', { status: 'On Leave' }), member('cy@t.io', 'DEVELOPER', { status: 'Inactive' }), member('di@t.io')]);
    expect(out.items[0].proposed!.email).toBe('di@t.io');
    expect(out.items[0].alternatives).toEqual([]);
  });
});

describe('planner robustness', () => {
  test('REGRESSION B-1: a member or leave with no email does not crash the planner', () => {
    const t = task({ priority: 'P1 - High' });
    const broken = { email: undefined as unknown as string, name: 'No Email', role: 'DEVELOPER', status: 'Active' };
    expect(() => plan([t], [broken, member('bo@t.io')])).not.toThrow();
    expect(plan([t], [broken, member('bo@t.io')]).items[0].proposed!.email).toBe('bo@t.io');
    expect(() => plan([t], [member('bo@t.io')], [leaveRec({ employeeEmail: undefined as unknown as string })])).not.toThrow();
  });
});

describe('streak freezing', () => {
  const days = (...d: string[]) => new Set(d);
  const submitted = (...d: string[]) => d.reduce((st, x) => recordStandupDate(st, x), undefined as ReturnType<typeof recordStandupDate> | undefined);
  // 2026-12-10 Thu, 11 Fri, 12 Sat, 13 Sun, 14 Mon, 15 Tue, 16 Wed, 17 Thu, 18 Fri.
  test('consecutive working days build the streak; weekends do not break it', () => {
    const st = submitted('2026-12-10', '2026-12-11', '2026-12-14');
    expect(displayedStreak(st, '2026-12-14', WORKDAYS, days())).toBe(3);
    expect(displayedStreak(st, '2026-12-13', WORKDAYS, days())).toBe(2); // Sunday: Monday not done yet
  });
  test('a missed working day ends the streak', () => {
    const st = submitted('2026-12-10', '2026-12-14'); // Friday missed
    expect(displayedStreak(st, '2026-12-14', WORKDAYS, days())).toBe(1);
  });
  test("today is not over yet: a missing standup today does not break yesterday's streak", () => {
    const st = submitted('2026-12-10', '2026-12-11');
    expect(displayedStreak(st, '2026-12-14', WORKDAYS, days())).toBe(2); // Monday, nothing submitted yet
    expect(displayedStreak(st, '2026-12-15', WORKDAYS, days())).toBe(0); // Tuesday: Monday was missed
  });
  test('submitting twice the same day does not double count', () => {
    const st = submitted('2026-12-11', '2026-12-11', '2026-12-11');
    expect(st!.dates).toEqual(['2026-12-11']);
    expect(displayedStreak(st, '2026-12-11', WORKDAYS, days())).toBe(1);
  });
  test('approved leave days are skipped: the streak continues after leave but not without it', () => {
    const st = submitted('2026-12-10', '2026-12-11', '2026-12-14', '2026-12-18');
    const leave = days('2026-12-15', '2026-12-16', '2026-12-17');
    expect(displayedStreak(st, '2026-12-18', WORKDAYS, leave)).toBe(4);
    expect(displayedStreak(st, '2026-12-18', WORKDAYS, days())).toBe(1);
  });
  test('frozen during the leave itself', () => {
    const st = submitted('2026-12-11', '2026-12-14');
    const leave = days('2026-12-15', '2026-12-16', '2026-12-17');
    expect(displayedStreak(st, '2026-12-16', WORKDAYS, leave)).toBe(2);
    expect(displayedStreak(st, '2026-12-16', WORKDAYS, days())).toBe(0); // same day, no leave: Tuesday was missed
  });
  test('REGRESSION E-1: a leave approved after the fact restores the streak even when the person has submitted since', () => {
    // Streak of 6 up to Mon 14, gap Tue 15 and Wed 16 (later approved as leave), then Thu 17 submitted.
    const st = submitted('2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-17');
    expect(displayedStreak(st, '2026-12-17', WORKDAYS, days())).toBe(1); // before approval
    expect(displayedStreak(st, '2026-12-17', WORKDAYS, days('2026-12-15', '2026-12-16'))).toBe(7); // after approval
  });
  test('revoking the leave takes the restored days away again', () => {
    const st = submitted('2026-12-14', '2026-12-17');
    expect(displayedStreak(st, '2026-12-17', WORKDAYS, days('2026-12-15', '2026-12-16'))).toBe(2);
    expect(displayedStreak(st, '2026-12-17', WORKDAYS, days())).toBe(1);
  });
  test('no standups, no streak', () => {
    expect(displayedStreak(undefined, '2026-12-16', WORKDAYS, days('2026-12-15'))).toBe(0);
    expect(displayedStreak({ dates: [] }, '2026-12-16', WORKDAYS, days())).toBe(0);
  });
  test('previousCountableDay walks over weekends and leave', () => {
    expect(previousCountableDay('2026-12-14', WORKDAYS, days())).toBe('2026-12-11');
    expect(previousCountableDay('2026-12-18', WORKDAYS, days('2026-12-17', '2026-12-16'))).toBe('2026-12-15');
  });
});

describe('out-of-office calendar block', () => {
  const ics = buildLeaveIcs({ ...LEAVE, employeeName: 'Ann, Q; Smith' }, { method: 'REQUEST', now: new Date('2026-12-10T08:00:00Z') })!;
  test('is an all-day busy-as-OOF event, end date exclusive', () => {
    expect(ics).toContain('METHOD:REQUEST');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261215');
    expect(ics).toContain('DTEND;VALUE=DATE:20261218');
    expect(ics).toContain('X-MICROSOFT-CDO-BUSYSTATUS:OOF');
    expect(ics).toContain('TRANSP:OPAQUE');
    expect(ics).toContain('UID:leave-LVE-1@questo.sbs');
    expect(ics).toContain('mailto:ann@t.io');
  });
  test('uses CRLF, escapes names and never names a leave type or reason', () => {
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l, 'utf8') <= 75)).toBe(true);
    expect(ics).toContain('CN="Ann, Q; Smith"');
    expect(ics).toContain('SUMMARY:Out of office');
    expect(ics).not.toMatch(/sick|medical|vacation|PTO/i);
  });
  test('CANCEL reuses the UID with a higher sequence', () => {
    const cancel = buildLeaveIcs(LEAVE, { method: 'CANCEL', sequence: 1 })!;
    expect(cancel).toContain('METHOD:CANCEL');
    expect(cancel).toContain('UID:leave-LVE-1@questo.sbs');
    expect(cancel).toContain('SEQUENCE:1');
    expect(cancel).toContain('STATUS:CANCELLED');
  });
  test('REGRESSION D-1/D-2/D-3: long non-ASCII and emoji names fold by octets without splitting a character; colon and quote names are quoted', () => {
    const names = ['Renée Ångström-Çelik de la Fuente y Álvarez-Montenegro Hernández', '日本語の名前日本語の名前日本語の名前日本語の名前', 'Pat \u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}\u{1F334}', 'Dr: Who "The Doctor"'];
    for (const name of names) {
      const out = buildLeaveIcs({ ...LEAVE, employeeName: name }, { method: 'REQUEST' })!;
      const lines = out.split('\r\n');
      expect(lines.every((l) => Buffer.byteLength(l, 'utf8') <= 75)).toBe(true);
      expect(out).not.toContain('\uFFFD');
      const unfolded = out.replace(/\r\n /g, '');
      expect(unfolded.includes(name.replace(/"/g, ' ').replace(/\s+/g, ' ').trim())).toBe(true); // the whole name survives unfolding
    }
    const colon = buildLeaveIcs({ ...LEAVE, employeeName: 'Dr: Who' }, { method: 'REQUEST' })!.replace(/\r\n /g, '');
    expect(colon).toContain('CN="Dr: Who";ROLE=REQ-PARTICIPANT');
  });
  test('invalid dates produce no event', () => {
    expect(buildLeaveIcs({ ...LEAVE, startDate: 'soon' }, { method: 'REQUEST' })).toBeNull();
    expect(buildLeaveIcs({ ...LEAVE, endDate: '2026-12-01' }, { method: 'REQUEST' })).toBeNull();
  });
  const meeting = (over: Partial<MeetingRecord>): MeetingRecord => ({
    meetingId: 'M1', title: 'Sprint sync', attendees: ['ann@t.io'], meetLink: '', scheduledAt: '2026-12-16T10:00', duration: 30, type: 'Sprint Planning',
    agenda: [], createdBy: 'Lead@t.io', status: 'Scheduled', ...over,
  });
  test('finds scheduled meetings inside the window that include the person (edges inclusive)', () => {
    const list = [
      meeting({ meetingId: 'in' }), meeting({ meetingId: 'first', scheduledAt: '2026-12-15 09:00' }), meeting({ meetingId: 'last', scheduledAt: '2026-12-17T23:30' }),
      meeting({ meetingId: 'before', scheduledAt: '2026-12-14T10:00' }), meeting({ meetingId: 'after', scheduledAt: '2026-12-18T10:00' }),
      meeting({ meetingId: 'done', status: 'Completed' }), meeting({ meetingId: 'other', attendees: ['bo@t.io'] }), meeting({ meetingId: 'weird', scheduledAt: 'tomorrow' }),
    ];
    const found = findMeetingConflicts(list, 'ANN@t.io', '2026-12-15', '2026-12-17');
    expect(found.map((m) => m.meetingId).sort()).toEqual(['first', 'in', 'last']);
    expect(found[0].organizer).toBe('lead@t.io');
  });
});

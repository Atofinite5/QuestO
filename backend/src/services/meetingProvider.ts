import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { MeetingRecord, store } from '../store/memoryStore.js';

export type MeetingRoomProvider = 'google-meet' | 'daily' | 'jitsi';

export interface ProvisionedRoomResult {
  meetLink: string;
  provider: MeetingRoomProvider;
  calendarEventUrl?: string;
}

function parseStartEndIso(scheduledAt: string, durationMinutes: number): { startIso: string; endIso: string } {
  const normalized = scheduledAt.includes('T') ? scheduledAt : scheduledAt.replace(' ', 'T');
  const startDate = new Date(normalized);
  const safeStart = Number.isNaN(startDate.getTime()) ? new Date(Date.now() + 3600_000) : startDate;
  const safeEnd = new Date(safeStart.getTime() + Math.max(15, durationMinutes || 30) * 60_000);
  return {
    startIso: safeStart.toISOString(),
    endIso: safeEnd.toISOString(),
  };
}

/**
 * Provision a real working video meeting link:
 * 1) Google Calendar API v3 (`conferenceDataVersion=1`, works on free @gmail.com too)
 * 2) Daily.co REST API (`DAILY_API_KEY`, 10k free mins/mo)
 * 3) Zero-key instant Jitsi WebRTC room (`meet.jit.si/QuestO-...`)
 */
export async function provisionRealMeetingRoom(meeting: {
  meetingId: string;
  title: string;
  attendees: string[];
  scheduledAt: string;
  duration: number;
  agenda?: string[];
}): Promise<ProvisionedRoomResult> {
  const { startIso, endIso } = parseStartEndIso(meeting.scheduledAt, meeting.duration);
  const googleToken = store.integrationSecrets.calendar?.accessToken || store.integrationSecrets.mail?.accessToken;

  // Tier 1: Real Google Calendar + Google Meet (works on personal Gmail with calendar.events scope)
  if (googleToken) {
    try {
      const requestId = `questo-${meeting.meetingId}-${crypto.randomBytes(4).toString('hex')}`;
      const calRes = await fetch(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${googleToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            summary: meeting.title,
            description: (meeting.agenda || []).join('\n'),
            start: { dateTime: startIso },
            end: { dateTime: endIso },
            attendees: (meeting.attendees || []).filter((e) => e.includes('@')).map((email) => ({ email })),
            conferenceData: {
              createRequest: {
                requestId,
                conferenceSolutionKey: { type: 'hangoutsMeet' },
              },
            },
          }),
          signal: AbortSignal.timeout(8000),
        }
      );

      if (calRes.ok) {
        const calJson = (await calRes.json()) as { hangoutLink?: string; htmlLink?: string };
        if (calJson.hangoutLink) {
          return {
            meetLink: calJson.hangoutLink,
            provider: 'google-meet',
            calendarEventUrl: calJson.htmlLink,
          };
        }
      }
    } catch (err) {
      console.warn('[meetings] Google Calendar Meet fallback:', err);
    }
  }

  // Tier 2: Daily.co REST Sandbox API (10,000 free mins/mo)
  if (env.dailyApiKey) {
    try {
      const roomSlug = `questo-${meeting.meetingId.toLowerCase().replace(/[^a-z0-9-]/g, '')}-${crypto.randomBytes(3).toString('hex')}`;
      const dailyRes = await fetch('https://api.daily.co/v1/rooms', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.dailyApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: roomSlug,
          privacy: 'public',
          properties: {
            exp: Math.floor(new Date(endIso).getTime() / 1000) + 7200,
          },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (dailyRes.ok) {
        const dailyJson = (await dailyRes.json()) as { url?: string };
        if (dailyJson.url) {
          return {
            meetLink: dailyJson.url,
            provider: 'daily',
          };
        }
      }
    } catch (err) {
      console.warn('[meetings] Daily.co room fallback:', err);
    }
  }

  // Tier 3: Zero-key real working Jitsi WebRTC room
  const slug = meeting.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22) || 'sync';
  const token = crypto.randomBytes(4).toString('hex');
  return {
    meetLink: `https://meet.jit.si/QuestO-${slug}-${token}`,
    provider: 'jitsi',
  };
}

function toIcsTimestamp(dateIso: string): string {
  return dateIso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildMeetingIcs(meeting: MeetingRecord): string {
  const { startIso, endIso } = parseStartEndIso(meeting.scheduledAt, meeting.duration);
  const nowIcs = toIcsTimestamp(new Date().toISOString());
  const escapeIcs = (s: unknown) =>
    String(s ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  const agendaList = Array.isArray(meeting.agenda) ? meeting.agenda : [];
  const safeMeetLink = String(meeting.meetLink || '').replace(/[\r\n]+/g, '').trim();
  const safeMeetingId = String(meeting.meetingId || 'meeting').replace(/[^A-Za-z0-9_.-]/g, '');
  const description = escapeIcs(`${agendaList.join('\n')}\n\nJoin Video Call: ${safeMeetLink}`);

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//QuestO//Meetings & Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${safeMeetingId}@questo.app`,
    `DTSTAMP:${nowIcs}`,
    `DTSTART:${toIcsTimestamp(startIso)}`,
    `DTEND:${toIcsTimestamp(endIso)}`,
    `SUMMARY:${escapeIcs(meeting.title)}`,
    `DESCRIPTION:${description}`,
    `LOCATION:${escapeIcs(safeMeetLink)}`,
    `URL:${escapeIcs(safeMeetLink)}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

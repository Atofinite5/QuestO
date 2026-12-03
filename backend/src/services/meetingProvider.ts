import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { MeetingRecord, store } from '../store/memoryStore.js';

export type MeetingRoomProvider = 'msteams' | 'google-meet' | 'daily' | 'jitsi' | 'custom';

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
 * - 'msteams': Creates a live Microsoft Teams onlineMeeting via Graph API when OAuth connected (or uses custom Teams link)
 * - 'google-meet' / 'auto': Google Calendar API v3 (`conferenceDataVersion=1`)
 * - Daily.co REST API (`DAILY_API_KEY`)
 * - Zero-key instant Jitsi WebRTC room (`meet.jit.si/QuestO-...`)
 */
export async function provisionRealMeetingRoom(meeting: {
  meetingId: string;
  title: string;
  attendees: string[];
  scheduledAt: string;
  duration: number;
  agenda?: string[];
  preferredProvider?: 'auto' | 'questo' | 'msteams' | 'google-meet' | 'daily' | 'custom';
  customMeetLink?: string;
}): Promise<ProvisionedRoomResult> {
  const { startIso, endIso } = parseStartEndIso(meeting.scheduledAt, meeting.duration);
  const pref = meeting.preferredProvider || 'auto';
  const cleanCustomLink = String(meeting.customMeetLink || '').trim();

  if (cleanCustomLink && /^https?:\/\//i.test(cleanCustomLink)) {
    const inferredProvider: MeetingRoomProvider = cleanCustomLink.includes('teams.microsoft.com') || cleanCustomLink.includes('teams.live.com')
      ? 'msteams'
      : cleanCustomLink.includes('meet.google.com')
      ? 'google-meet'
      : pref === 'msteams'
      ? 'msteams'
      : 'custom';
    return {
      meetLink: cleanCustomLink,
      provider: inferredProvider,
    };
  }

  // Microsoft Teams via Microsoft Graph v1.0 /me/onlineMeetings
  const teamsToken = store.integrationSecrets.teams?.accessToken;
  if (pref === 'msteams') {
    if (!teamsToken || teamsToken.startsWith('http')) {
      const err = new Error(
        'Microsoft Teams OAuth is not connected yet. Connect Microsoft Teams in Settings (or paste your Teams meeting URL).'
      );
      (err as any).statusCode = 400;
      throw err;
    }
    const msRes = await fetch('https://graph.microsoft.com/v1.0/me/onlineMeetings', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${teamsToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDateTime: startIso,
        endDateTime: endIso,
        subject: meeting.title,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const msJson = (await msRes.json().catch(() => ({}))) as {
      joinWebUrl?: string;
      joinUrl?: string;
      error?: { message?: string };
    };
    const joinUrl = msJson.joinWebUrl || msJson.joinUrl;
    if (!msRes.ok || !joinUrl) {
      const err = new Error(msJson.error?.message || `Microsoft Teams meeting creation failed (HTTP ${msRes.status}).`);
      (err as any).statusCode = 502;
      throw err;
    }
    return {
      meetLink: joinUrl,
      provider: 'msteams',
    };
  }

  // Tier 1: Real Google Calendar + Google Meet
  const googleToken = store.integrationSecrets.calendar?.accessToken || store.integrationSecrets.mail?.accessToken;
  if (googleToken && pref !== 'questo' && pref !== 'daily') {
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

  // Tier 2: Daily.co REST Sandbox API
  if (env.dailyApiKey && pref !== 'questo') {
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
    meetLink: `https://meet.jit.si/Questo-${slug}-${token}`,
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
    'PRODID:-//Questo//Meetings & Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${safeMeetingId}@questo.app`,
    `DTSTAMP:${nowIcs}`,
    `DTSTART:${toIcsTimestamp(startIso)}`,
    `DTEND:${toIcsTimestamp(endIso)}`,
    `SUMMARY:${escapeIcs(meeting.title)}`,
    `LOCATION:${escapeIcs(safeMeetLink)}`,
    `DESCRIPTION:${description}`,
    `URL:${safeMeetLink}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

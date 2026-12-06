import crypto from 'node:crypto';
import { Request } from 'express';
import { env } from '../config/env.js';
import { store, UserDeviceRecord } from '../store/memoryStore.js';
import { getSupabaseClient } from './dataService.js';
import { pgQuery } from './pgPool.js';
import { RedisService } from './redisService.js';

export const IDLE_CUTOFF_MINUTES = env.sessionIdleMinutes; // 15-20 min configurable, default 15m
export const IDLE_CUTOFF_MS = IDLE_CUTOFF_MINUTES * 60_000;

export interface ParsedDeviceInfo {
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  os: string;
  browser: string;
  userAgent: string;
}

export interface ClientDeviceHints {
  platform?: string;
  mobile?: boolean;
  model?: string;
  browser?: string;
}

function makeDeviceKey(orgId: string, email: string, deviceId: string): string {
  return `${orgId.trim().toLowerCase() || 'global'}::${email.trim().toLowerCase()}::${deviceId.trim()}`;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function extractClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  const xReal = req.headers['x-real-ip'];
  const forwarded = req.headers['x-forwarded-for'];
  const raw =
    (typeof cfIp === 'string' && cfIp) ||
    (Array.isArray(forwarded) ? forwarded[0] : typeof forwarded === 'string' ? forwarded.split(',')[0] : '') ||
    (typeof xReal === 'string' && xReal) ||
    req.socket?.remoteAddress ||
    '';
  return String(raw).replace('::ffff:', '').trim();
}

function isPrivateOrLocalIp(ip: string): boolean {
  if (!ip) return true;
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  const m = ip.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return false;
}

function headerStr(req: Request, name: string): string {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? String(v[0] || '').trim() : typeof v === 'string' ? v.trim() : '';
}

export async function resolveApproxLocation(req: Request, ip: string): Promise<string> {
  // 1. Proxy / CDN GeoIP headers (Cloudflare, Vercel, Nginx/Caddy GeoIP)
  const city =
    headerStr(req, 'cf-ipcity') ||
    headerStr(req, 'x-vercel-ip-city') ||
    headerStr(req, 'x-geo-city');
  const region =
    headerStr(req, 'cf-region') ||
    headerStr(req, 'x-vercel-ip-country-region') ||
    headerStr(req, 'x-geo-region');
  const country =
    headerStr(req, 'cf-ipcountry') ||
    headerStr(req, 'x-vercel-ip-country') ||
    headerStr(req, 'x-geo-country');

  if (city || region || country) {
    return [decodeURIComponent(city), decodeURIComponent(region), country]
      .filter((p) => Boolean(p && p !== 'XX' && p !== 'T1'))
      .join(', ');
  }

  if (isPrivateOrLocalIp(ip)) {
    return 'Local Network';
  }

  // 2. Cached GeoIP lookup
  const cacheKey = `geo:${ip}`;
  const cached = await RedisService.cacheGet(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        success?: boolean;
        city?: string;
        region?: string;
        country_code?: string;
        country?: string;
      };
      if (json.success !== false) {
        const formatted = [json.city, json.region, json.country_code || json.country]
          .filter(Boolean)
          .join(', ');
        if (formatted) {
          await RedisService.cacheSet(cacheKey, formatted, 86_400);
          return formatted;
        }
      }
    }
  } catch {
    /* non-fatal: GeoIP lookup must never stall auth/activity */
  }

  return 'Unknown Location';
}

export function parseDeviceInfo(req: Request, hints?: ClientDeviceHints): ParsedDeviceInfo {
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const chPlatform = headerStr(req, 'sec-ch-ua-platform').replace(/"/g, '');
  const chModel = headerStr(req, 'sec-ch-ua-model').replace(/"/g, '');
  const chMobile = headerStr(req, 'sec-ch-ua-mobile');
  const chUa = headerStr(req, 'sec-ch-ua');

  const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(ua);
  const isMobile =
    !isTablet &&
    (Boolean(hints?.mobile) || chMobile === '?1' || /Mobile|iPhone|Android.*Mobile|Windows Phone/i.test(ua));
  const deviceType: ParsedDeviceInfo['deviceType'] = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';

  let os = hints?.platform || chPlatform || '';
  if (!os) {
    if (/iPhone|iPad|iPod/i.test(ua)) os = isTablet ? 'iPadOS' : 'iOS';
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
    else if (/Windows NT/i.test(ua)) os = 'Windows';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/CrOS/i.test(ua)) os = 'ChromeOS';
    else if (/Linux/i.test(ua)) os = 'Linux';
    else os = 'Unknown OS';
  }
  if (os === 'MacIntel' || os === 'macOS') os = 'macOS';
  if (os === 'Win32' || os === 'Windows') os = 'Windows';

  let browser = hints?.browser || '';
  if (!browser) {
    if (/Edg\//i.test(ua) || /Microsoft Edge/i.test(chUa)) browser = 'Edge';
    else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';
    else if (/Chrome\//i.test(ua) || /Google Chrome/i.test(chUa)) browser = 'Chrome';
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
    else if (/curl\//i.test(ua)) browser = 'CLI (curl)';
    else if (/Bun\//i.test(ua)) browser = 'Bun Client';
    else browser = 'Web Browser';
  }

  const modelHint = (hints?.model || chModel || '').trim();
  let modelLabel = modelHint;
  if (!modelLabel) {
    if (/iPhone/i.test(ua)) modelLabel = 'iPhone';
    else if (/iPad/i.test(ua)) modelLabel = 'iPad';
    else if (/Macintosh/i.test(ua)) modelLabel = 'Mac';
    else if (/Windows/i.test(ua)) modelLabel = 'Windows PC';
    else if (/Android/i.test(ua)) modelLabel = isTablet ? 'Android Tablet' : 'Android Phone';
    else if (/Linux/i.test(ua)) modelLabel = 'Linux Workstation';
    else modelLabel = os;
  }

  const deviceName = `${modelLabel} · ${browser}`;
  return { deviceName, deviceType, os, browser, userAgent: ua };
}

function mapDeviceFromDb(r: any): UserDeviceRecord {
  return {
    id: String(r.id),
    deviceId: String(r.device_id),
    email: String(r.email || '').toLowerCase(),
    orgId: String(r.org_id || ''),
    deviceName: String(r.device_name || 'Unknown Device'),
    deviceType: r.device_type === 'mobile' || r.device_type === 'tablet' ? r.device_type : 'desktop',
    os: String(r.os || 'Unknown OS'),
    browser: String(r.browser || 'Unknown Browser'),
    ipAddress: String(r.ip_address || ''),
    location: String(r.location || ''),
    signedInAt: r.signed_in_at ? new Date(r.signed_in_at).toISOString() : new Date().toISOString(),
    lastActiveAt: r.last_active_at ? new Date(r.last_active_at).toISOString() : new Date().toISOString(),
    activeSecondsToday: Number(r.active_seconds_today || 0),
    totalActiveSeconds: Number(r.total_active_seconds || 0),
    activeDate: String(r.active_date || todayUtc()),
    status: r.status === 'offline' || r.status === 'revoked' ? r.status : 'active',
    userAgent: String(r.user_agent || ''),
    metadata: r.metadata && typeof r.metadata === 'object' ? r.metadata : {},
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

function mapDeviceToSupabase(d: UserDeviceRecord): Record<string, unknown> {
  return {
    id: d.id,
    device_id: d.deviceId,
    email: d.email,
    org_id: d.orgId,
    device_name: d.deviceName,
    device_type: d.deviceType,
    os: d.os,
    browser: d.browser,
    ip_address: d.ipAddress,
    location: d.location,
    signed_in_at: d.signedInAt,
    last_active_at: d.lastActiveAt,
    active_seconds_today: d.activeSecondsToday,
    total_active_seconds: d.totalActiveSeconds,
    active_date: d.activeDate,
    status: d.status,
    user_agent: d.userAgent,
    metadata: d.metadata || {},
    updated_at: d.updatedAt,
  };
}

async function persistDevice(d: UserDeviceRecord): Promise<void> {
  store.userDevices[d.id] = d;
  const pg = await pgQuery(
    `INSERT INTO public.user_devices (
       id, device_id, email, org_id, device_name, device_type, os, browser,
       ip_address, location, signed_in_at, last_active_at, active_seconds_today,
       total_active_seconds, active_date, status, user_agent, metadata, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19)
     ON CONFLICT (id) DO UPDATE SET
       device_name = EXCLUDED.device_name,
       device_type = EXCLUDED.device_type,
       os = EXCLUDED.os,
       browser = EXCLUDED.browser,
       ip_address = EXCLUDED.ip_address,
       location = EXCLUDED.location,
       last_active_at = EXCLUDED.last_active_at,
       active_seconds_today = EXCLUDED.active_seconds_today,
       total_active_seconds = EXCLUDED.total_active_seconds,
       active_date = EXCLUDED.active_date,
       status = EXCLUDED.status,
       user_agent = EXCLUDED.user_agent,
       metadata = EXCLUDED.metadata,
       updated_at = EXCLUDED.updated_at`,
    [
      d.id,
      d.deviceId,
      d.email,
      d.orgId,
      d.deviceName,
      d.deviceType,
      d.os,
      d.browser,
      d.ipAddress,
      d.location,
      d.signedInAt,
      d.lastActiveAt,
      d.activeSecondsToday,
      d.totalActiveSeconds,
      d.activeDate,
      d.status,
      d.userAgent,
      JSON.stringify(d.metadata || {}),
      d.updatedAt,
    ]
  );
  if (!pg) {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('user_devices').upsert(mapDeviceToSupabase(d)).then(
        () => {},
        () => {}
      );
    }
  }
}

export function isDeviceOnline(d: Pick<UserDeviceRecord, 'status' | 'lastActiveAt'>, nowMs = Date.now()): boolean {
  if (d.status !== 'active') return false;
  const lastMs = Date.parse(d.lastActiveAt);
  if (Number.isNaN(lastMs)) return false;
  return nowMs - lastMs <= IDLE_CUTOFF_MS;
}

export function deriveEffectiveStatus(d: UserDeviceRecord, nowMs = Date.now()): 'active' | 'offline' | 'revoked' {
  if (d.status === 'revoked') return 'revoked';
  return isDeviceOnline(d, nowMs) ? 'active' : 'offline';
}

export function sanitizeDeviceSummary(d: UserDeviceRecord, currentDeviceId?: string) {
  const effectiveStatus = deriveEffectiveStatus(d);
  return {
    id: d.id,
    deviceId: d.deviceId,
    deviceName: d.deviceName,
    deviceType: d.deviceType,
    os: d.os,
    browser: d.browser,
    ipAddress: d.ipAddress,
    location: d.location || 'Unknown Location',
    signedInAt: d.signedInAt,
    lastActiveAt: d.lastActiveAt,
    activeHours: Math.round((d.totalActiveSeconds / 3600) * 100) / 100,
    activeMinutesToday: Math.round((d.activeSecondsToday / 60) * 10) / 10,
    totalActiveSeconds: d.totalActiveSeconds,
    status: effectiveStatus,
    isCurrent: Boolean(currentDeviceId && currentDeviceId === d.deviceId),
  };
}

export function resolveDeviceIdFromRequest(req: Request, explicitDeviceId?: string): string {
  const fromBody = String(explicitDeviceId || '').trim();
  if (fromBody) return fromBody.slice(0, 128);
  const fromHeader = headerStr(req, 'x-questo-device-id');
  if (fromHeader) return fromHeader.slice(0, 128);
  const ua = String(req.headers['user-agent'] || '');
  const ip = extractClientIp(req);
  const hash = crypto.createHash('sha256').update(`${ip}::${ua}`).digest('hex').slice(0, 16);
  return `auto-${hash}`;
}

export const DeviceSessionService = {
  async recordSignIn(
    req: Request,
    params: { email: string; orgId?: string; deviceId?: string; clientHints?: ClientDeviceHints }
  ): Promise<UserDeviceRecord> {
    const email = params.email.trim().toLowerCase();
    const orgId = String(params.orgId || '').trim();
    const deviceId = resolveDeviceIdFromRequest(req, params.deviceId);
    const id = makeDeviceKey(orgId, email, deviceId);

    const existing = await this.getDeviceByKey(id);
    const parsed = parseDeviceInfo(req, params.clientHints);
    const ipAddress = extractClientIp(req);
    const location = await resolveApproxLocation(req, ipAddress);
    const nowIso = new Date().toISOString();
    const today = todayUtc();

    const record: UserDeviceRecord = {
      id,
      deviceId,
      email,
      orgId,
      deviceName: parsed.deviceName,
      deviceType: parsed.deviceType,
      os: parsed.os,
      browser: parsed.browser,
      ipAddress,
      location,
      signedInAt: nowIso,
      lastActiveAt: nowIso,
      activeSecondsToday: existing?.activeDate === today ? existing.activeSecondsToday : 0,
      totalActiveSeconds: existing?.totalActiveSeconds || 0,
      activeDate: today,
      status: 'active',
      userAgent: parsed.userAgent,
      metadata: { ...(existing?.metadata || {}), lastSignInAt: nowIso },
      updatedAt: nowIso,
    };

    await persistDevice(record);
    return record;
  },

  async recordActivityHeartbeat(
    req: Request,
    params: {
      email: string;
      orgId?: string;
      deviceId?: string;
      activeSecondsDelta?: number;
      inputEventsCount?: number;
      status?: 'active' | 'offline';
      lastInputAt?: string;
      clientHints?: ClientDeviceHints;
    }
  ): Promise<{ device: UserDeviceRecord; revoked: boolean }> {
    const email = params.email.trim().toLowerCase();
    const orgId = String(params.orgId || '').trim();
    const deviceId = resolveDeviceIdFromRequest(req, params.deviceId);
    const id = makeDeviceKey(orgId, email, deviceId);

    const existing = await this.getDeviceByKey(id);
    if (existing?.status === 'revoked') {
      return { device: existing, revoked: true };
    }

    const parsed = parseDeviceInfo(req, params.clientHints);
    const ipAddress = extractClientIp(req);
    const location =
      existing?.ipAddress === ipAddress && existing?.location && existing.location !== 'Unknown Location'
        ? existing.location
        : await resolveApproxLocation(req, ipAddress);

    const nowIso = new Date().toISOString();
    const today = todayUtc();
    const inputCount = Math.max(0, Number(params.inputEventsCount || 0));
    const requestedDelta = Math.max(0, Math.min(120, Math.round(Number(params.activeSecondsDelta || 0))));

    // Only count seconds when genuine user input occurred and device is reporting active
    const deltaToAdd = params.status !== 'offline' && inputCount > 0 ? requestedDelta : 0;

    // Validate lastInputAt against idle cutoff
    let nextStatus: 'active' | 'offline' = params.status === 'offline' ? 'offline' : 'active';
    let nextLastActiveAt = existing?.lastActiveAt || nowIso;

    if (nextStatus === 'active' && (inputCount > 0 || !existing)) {
      const candidateMs = params.lastInputAt ? Date.parse(params.lastInputAt) : Date.now();
      const safeMs = Number.isFinite(candidateMs) ? Math.min(Date.now(), candidateMs) : Date.now();
      nextLastActiveAt = new Date(safeMs).toISOString();
      if (Date.now() - safeMs > IDLE_CUTOFF_MS) {
        nextStatus = 'offline';
      }
    } else if (nextStatus === 'active' && existing) {
      // No new input events in this ping; preserve lastActiveAt and apply idle cutoff
      if (Date.now() - Date.parse(existing.lastActiveAt) > IDLE_CUTOFF_MS) {
        nextStatus = 'offline';
      }
    }

    const prevToday = existing?.activeDate === today ? existing.activeSecondsToday : 0;
    const record: UserDeviceRecord = {
      id,
      deviceId,
      email,
      orgId,
      deviceName: parsed.deviceName,
      deviceType: parsed.deviceType,
      os: parsed.os,
      browser: parsed.browser,
      ipAddress: ipAddress || existing?.ipAddress || '',
      location: location || existing?.location || 'Unknown Location',
      signedInAt: existing?.signedInAt || nowIso,
      lastActiveAt: nextLastActiveAt,
      activeSecondsToday: prevToday + deltaToAdd,
      totalActiveSeconds: (existing?.totalActiveSeconds || 0) + deltaToAdd,
      activeDate: today,
      status: nextStatus,
      userAgent: parsed.userAgent || existing?.userAgent || '',
      metadata: {
        ...(existing?.metadata || {}),
        lastHeartbeatAt: nowIso,
        lastInputEventsCount: inputCount,
      },
      updatedAt: nowIso,
    };

    await persistDevice(record);
    return { device: record, revoked: false };
  },

  async getDeviceByKey(id: string): Promise<UserDeviceRecord | null> {
    if (store.userDevices[id]) return store.userDevices[id];
    const pg = await pgQuery('SELECT * FROM public.user_devices WHERE id = $1 LIMIT 1', [id]);
    if (pg?.rows[0]) {
      const mapped = mapDeviceFromDb(pg.rows[0]);
      store.userDevices[mapped.id] = mapped;
      return mapped;
    }
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('user_devices').select('*').eq('id', id).maybeSingle();
      if (!error && data) {
        const mapped = mapDeviceFromDb(data);
        store.userDevices[mapped.id] = mapped;
        return mapped;
      }
    }
    return null;
  },

  async getUserDevices(email: string, orgId?: string): Promise<UserDeviceRecord[]> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOrg = String(orgId || '').trim().toLowerCase();

    const pg = cleanOrg
      ? await pgQuery(
          'SELECT * FROM public.user_devices WHERE lower(email) = $1 AND (lower(org_id) = $2 OR org_id = \'\') ORDER BY last_active_at DESC',
          [cleanEmail, cleanOrg]
        )
      : await pgQuery(
          'SELECT * FROM public.user_devices WHERE lower(email) = $1 ORDER BY last_active_at DESC',
          [cleanEmail]
        );
    if (pg) {
      const list = pg.rows.map(mapDeviceFromDb);
      for (const d of list) store.userDevices[d.id] = d;
      return list;
    }

    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb
        .from('user_devices')
        .select('*')
        .ilike('email', cleanEmail)
        .order('last_active_at', { ascending: false })
        .limit(50);
      if (!error && data) {
        const mapped = data
          .map(mapDeviceFromDb)
          .filter((d) => !cleanOrg || !d.orgId || d.orgId.toLowerCase() === cleanOrg);
        for (const d of mapped) store.userDevices[d.id] = d;
        return mapped;
      }
    }

    return Object.values(store.userDevices)
      .filter((d) => d.email.toLowerCase() === cleanEmail)
      .filter((d) => !cleanOrg || !d.orgId || d.orgId.toLowerCase() === cleanOrg)
      .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
  },

  async getOrgDevices(orgId: string): Promise<UserDeviceRecord[]> {
    const cleanOrg = orgId.trim().toLowerCase();
    const pg = await pgQuery(
      'SELECT * FROM public.user_devices WHERE lower(org_id) = $1 ORDER BY last_active_at DESC LIMIT 500',
      [cleanOrg]
    );
    if (pg) {
      const list = pg.rows.map(mapDeviceFromDb);
      for (const d of list) store.userDevices[d.id] = d;
      return list;
    }

    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb
        .from('user_devices')
        .select('*')
        .ilike('org_id', cleanOrg)
        .order('last_active_at', { ascending: false })
        .limit(500);
      if (!error && data) {
        const list = data.map(mapDeviceFromDb);
        for (const d of list) store.userDevices[d.id] = d;
        return list;
      }
    }

    return Object.values(store.userDevices)
      .filter((d) => d.orgId.toLowerCase() === cleanOrg)
      .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
  },

  async revokeDevice(email: string, orgId: string, deviceId: string): Promise<UserDeviceRecord | null> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOrg = orgId.trim().toLowerCase();
    const devices = await this.getUserDevices(cleanEmail, cleanOrg || undefined);
    const target = devices.find((d) => d.deviceId === deviceId || d.id === deviceId);
    if (!target) return null;

    target.status = 'revoked';
    target.updatedAt = new Date().toISOString();
    await persistDevice(target);
    return target;
  },
};

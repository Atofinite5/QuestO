import { Request, Response, Router } from 'express';
import { DataService, GOVERNING_ORG_ID, resolveRequestOrgId } from '../services/dataService.js';
import {
  DeviceSessionService,
  IDLE_CUTOFF_MINUTES,
  resolveDeviceIdFromRequest,
  sanitizeDeviceSummary,
} from '../services/deviceSessionService.js';
import { verifyAuthToken } from '../services/userAuthService.js';

export const devicesRouter = Router();

function extractAuthActor(req: Request): { email: string; role: string; orgId: string } | null {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return null;
  const payload = verifyAuthToken(bearer);
  if (!payload) return null;
  return {
    email: payload.email.trim().toLowerCase(),
    role: payload.role.toUpperCase(),
    orgId: payload.orgId || '',
  };
}

devicesRouter.post('/auth/activity', async (req: Request, res: Response) => {
  let body: Record<string, any> = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body);
    } catch {
      body = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }

  const actor = extractAuthActor(req);
  // Allow sendBeacon (text/plain) with signed token inside body.token when headers aren't customizable
  let tokenActor = actor;
  if (!tokenActor && typeof body.token === 'string' && body.token.trim()) {
    const p = verifyAuthToken(body.token.trim());
    if (p) {
      tokenActor = {
        email: p.email.trim().toLowerCase(),
        role: p.role.toUpperCase(),
        orgId: p.orgId || '',
      };
    }
  }

  if (!tokenActor) {
    return res.status(401).json({ status: 'error', message: 'Valid session token is required for activity telemetry.' });
  }

  const orgId =
    resolveRequestOrgId(req) ||
    (typeof body.orgId === 'string' && body.orgId.trim() !== GOVERNING_ORG_ID ? body.orgId.trim() : '') ||
    (tokenActor.orgId !== GOVERNING_ORG_ID ? tokenActor.orgId : '');

  const result = await DeviceSessionService.recordActivityHeartbeat(req, {
    email: tokenActor.email,
    orgId,
    deviceId: typeof body.deviceId === 'string' ? body.deviceId : undefined,
    activeSecondsDelta: Number(body.activeSecondsDelta || 0),
    inputEventsCount: Number(body.inputEventsCount || 0),
    status: body.status === 'offline' ? 'offline' : 'active',
    lastInputAt: typeof body.lastInputAt === 'string' ? body.lastInputAt : undefined,
    clientHints: body.clientHints && typeof body.clientHints === 'object' ? body.clientHints : undefined,
  });

  if (result.revoked) {
    return res.status(401).json({ status: 'error', code: 'DEVICE_REVOKED', message: 'This device session has been signed out.' });
  }

  const summary = sanitizeDeviceSummary(result.device, result.device.deviceId);
  return res.json({
    status: 'success',
    idleCutoffMinutes: IDLE_CUTOFF_MINUTES,
    device: summary,
  });
});

devicesRouter.get('/auth/devices', async (req: Request, res: Response) => {
  const actor = extractAuthActor(req);
  if (!actor) {
    return res.status(401).json({ status: 'error', message: 'Authentication required.' });
  }

  const requestedOrg = resolveRequestOrgId(req);
  const effectiveOrg =
    actor.role === 'SUPER_ADMIN'
      ? ''
      : actor.orgId && actor.orgId !== GOVERNING_ORG_ID
      ? actor.orgId
      : requestedOrg || '';

  const currentDeviceId = resolveDeviceIdFromRequest(req);
  const rawDevices = await DeviceSessionService.getUserDevices(actor.email, effectiveOrg || undefined);
  const devices = rawDevices.map((d) => sanitizeDeviceSummary(d, currentDeviceId));

  const active = devices.filter((d) => d.status === 'active').length;
  const offline = devices.filter((d) => d.status === 'offline').length;
  const revoked = devices.filter((d) => d.status === 'revoked').length;
  const totalActiveHours =
    Math.round(devices.reduce((sum, d) => sum + d.totalActiveSeconds, 0) / 36) / 100;

  return res.json({
    status: 'success',
    idleCutoffMinutes: IDLE_CUTOFF_MINUTES,
    summary: {
      total: devices.filter((d) => d.status !== 'revoked').length,
      active,
      offline,
      revoked,
      totalActiveHours,
    },
    devices,
  });
});

devicesRouter.post('/auth/devices/:deviceId/revoke', async (req: Request, res: Response) => {
  const actor = extractAuthActor(req);
  if (!actor) {
    return res.status(401).json({ status: 'error', message: 'Authentication required.' });
  }
  const deviceId = String(req.params.deviceId || '').trim();
  if (!deviceId) {
    return res.status(400).json({ status: 'error', message: 'deviceId is required.' });
  }
  const orgId =
    resolveRequestOrgId(req) || (actor.orgId && actor.orgId !== GOVERNING_ORG_ID ? actor.orgId : '');
  const revoked = await DeviceSessionService.revokeDevice(actor.email, orgId, deviceId);
  if (!revoked) {
    return res.status(404).json({ status: 'error', message: 'Device not found.' });
  }

  await DataService.recordSecurityEvent({
    id: `sec-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    createdAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
    category: 'AUTH',
    action: 'DEVICE_REVOKED',
    severity: 'INFO',
    actorEmail: actor.email,
    actorName: actor.email.split('@')[0],
    actorRole: actor.role,
    companyId: orgId || GOVERNING_ORG_ID,
    route: '/app/settings',
    method: 'device-revoke',
    ipAddress: revoked.ipAddress,
    userAgent: revoked.userAgent,
    metadata: { revokedDeviceId: revoked.deviceId, deviceName: revoked.deviceName },
  });

  return res.json({ status: 'success', device: sanitizeDeviceSummary(revoked) });
});

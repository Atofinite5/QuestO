import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

const EPHEMERAL_OAUTH_SECRET = crypto.randomBytes(32).toString('hex');

/** Checks whether a string is a valid single email address without header injection chars. */
export function isValidEmail(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (/[\r\n,;<>]/.test(trimmed)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

/** Strips CR/LF control characters to prevent SMTP/HTTP header injection. */
export function stripHeaderControls(value: unknown): string {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

/** Validates GitHub `owner/repo` slug without path traversal or query/fragment characters. */
export function isValidGitHubRepoSlug(repo: unknown): repo is string {
  if (typeof repo !== 'string') return false;
  const trimmed = repo.trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)) return false;
  const [owner, name] = trimmed.split('/');
  if (!owner || !name || owner === '.' || owner === '..' || name === '.' || name === '..') return false;
  return true;
}

/** Restricts redirect paths to same-origin relative paths (blocks `//evil.com`). */
export function sanitizeRelativeRedirect(raw: unknown, fallback = '/app/settings'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed;
}

/** Returns true if an IPv4 or IPv6 address is loopback, private, link-local, or reserved. */
export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }
  return true;
}

/**
 * Validates an outbound URL or host against SSRF by blocking private/loopback/metadata IPs
 * and optionally restricting hostnames (e.g. Google Apps Script).
 */
export async function assertSafeOutboundUrl(
  rawUrl: string,
  opts: { allowedHosts?: string[]; requireHttps?: boolean } = {}
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  const allowedProtocols = opts.requireHttps ? ['https:'] : ['http:', 'https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`Unsupported URL protocol (${parsed.protocol}).`);
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Private or loopback hostnames are not allowed.');
  }

  if (opts.allowedHosts && opts.allowedHosts.length > 0) {
    const hostAllowed = opts.allowedHosts.some(
      (h) => hostname === h || hostname.endsWith(`.${h}`)
    );
    if (!hostAllowed) {
      throw new Error(`Host "${hostname}" is not in the permitted allowlist.`);
    }
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Private or reserved IP addresses are not allowed.');
    }
    return parsed;
  }

  try {
    const addrs = await dns.lookup(hostname, { all: true });
    if (addrs.length === 0 || addrs.some((a) => isPrivateOrReservedIp(a.address))) {
      throw new Error('Target host resolves to a private or reserved IP address.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private or reserved')) throw err;
    throw new Error(`Could not resolve target host "${hostname}".`);
  }

  return parsed;
}

/** Validates an SMTP host against loopback/metadata/private IP targets. */
export async function assertSafeSmtpHost(rawHost: string): Promise<string> {
  const host = rawHost.trim().toLowerCase();
  if (!host || /[\s/\\@:]/.test(host)) {
    throw new Error('Invalid SMTP hostname.');
  }
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private or loopback SMTP hostnames are not allowed.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or reserved SMTP IP addresses are not allowed.');
    }
    return host;
  }
  const addrs = await dns.lookup(host, { all: true }).catch(() => []);
  if (addrs.some((a) => isPrivateOrReservedIp(a.address))) {
    throw new Error('SMTP host resolves to a private or reserved IP address.');
  }
  return host;
}

function getOAuthStateSecret(fallbackSecret?: string): string {
  return process.env.OAUTH_STATE_SECRET || fallbackSecret || EPHEMERAL_OAUTH_SECRET;
}

/** Signs an OAuth state payload with HMAC-SHA256 + timestamp + nonce to prevent CSRF. */
export function signOAuthState(payload: Record<string, unknown>, secretHint?: string): string {
  const body = {
    ...payload,
    nonce: crypto.randomBytes(12).toString('hex'),
    iat: Date.now(),
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOAuthStateSecret(secretHint))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

/** Verifies an HMAC-SHA256 OAuth state token (max age 15 minutes). */
export function verifyOAuthState<T extends Record<string, unknown>>(
  raw: string | undefined,
  secretHint?: string,
  maxAgeMs = 15 * 60_000
): T | null {
  if (!raw || !raw.includes('.')) return null;
  const [encoded, sig] = raw.split('.');
  if (!encoded || !sig) return null;

  const expected = crypto
    .createHmac('sha256', getOAuthStateSecret(secretHint))
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T & { iat?: number };
    if (typeof parsed.iat !== 'number' || Date.now() - parsed.iat > maxAgeMs) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Generates a collision-resistant uppercase hex suffix (6 chars = 16.7M space). */
export function randomIdSuffix(bytes = 3): string {
  return crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

import { env } from '../config/env.js';
import { assertSafeOutboundUrl } from '../utils/security.js';

/**
 * Server-side Google Apps Script Integration Gateway.
 * Safely attaches GAS_SHARED_TOKEN from backend/.env so secrets never reach the browser.
 */
export async function callGasGateway(
  action: string,
  payload: Record<string, unknown> = {},
  overrideUrl?: string
): Promise<Record<string, unknown> | null> {
  const targetUrl = (overrideUrl || env.gasWebAppUrl || '').trim();
  if (!targetUrl) return null;

  await assertSafeOutboundUrl(targetUrl, {
    allowedHosts: ['script.google.com', 'script.googleusercontent.com'],
    requireHttps: true,
  });

  const response = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action,
      token: env.gasSharedToken || undefined,
      ...payload,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`GAS gateway HTTP ${response.status}`);
  }

  return (await response.json()) as Record<string, unknown>;
}

/**
 * Minimal Slack Web API client for bot-token calls (DMs, user lookup, message updates).
 * SLACK_API_BASE overrides https://slack.com/api so tests can point at a local mock.
 */
export interface SlackApiResult<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  data?: T;
  scopes?: string[];
}

function apiBase(): string {
  return (process.env.SLACK_API_BASE || 'https://slack.com/api').replace(/\/$/, '');
}

export async function slackCall<T = Record<string, any>>(
  token: string,
  method: string,
  body: Record<string, unknown> = {},
  httpMethod: 'GET' | 'POST' = 'POST'
): Promise<SlackApiResult<T>> {
  if (!token) return { ok: false, error: 'no_token' };
  try {
    let url = `${apiBase()}/${method}`;
    const init: RequestInit = {
      method: httpMethod,
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    };
    if (httpMethod === 'GET') {
      const qs = new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]));
      url += `?${qs.toString()}`;
    } else {
      (init.headers as Record<string, string>)['Content-Type'] = 'application/json; charset=utf-8';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(url, init);
    const scopes = String(res.headers.get('x-oauth-scopes') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const json = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) return { ok: false, error: json.error || `HTTP ${res.status}`, scopes };
    return { ok: true, data: json, scopes };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'slack_request_failed' };
  }
}

export interface SlackUserInfo {
  id: string;
  tz?: string;
  name?: string;
}

export const SlackApi = {
  async lookupUserByEmail(token: string, email: string): Promise<SlackApiResult<SlackUserInfo>> {
    const r = await slackCall<{ user?: { id: string; tz?: string; real_name?: string; name?: string } }>(
      token,
      'users.lookupByEmail',
      { email },
      'GET'
    );
    if (!r.ok || !r.data?.user?.id) return { ok: false, error: r.error || 'users_not_found' };
    const u = r.data.user;
    return { ok: true, data: { id: u.id, tz: u.tz, name: u.real_name || u.name } };
  },

  async openDm(token: string, userId: string): Promise<SlackApiResult<{ channelId: string }>> {
    const r = await slackCall<{ channel?: { id: string } }>(token, 'conversations.open', { users: userId });
    if (!r.ok || !r.data?.channel?.id) return { ok: false, error: r.error || 'channel_not_found', scopes: r.scopes };
    return { ok: true, data: { channelId: r.data.channel.id }, scopes: r.scopes };
  },

  async postMessage(
    token: string,
    channel: string,
    text: string,
    blocks?: unknown[],
    threadTs?: string
  ): Promise<SlackApiResult<{ ts: string; channel: string }>> {
    const r = await slackCall<{ ts?: string; channel?: string }>(token, 'chat.postMessage', {
      channel,
      text,
      ...(blocks ? { blocks } : {}),
      ...(threadTs ? { thread_ts: threadTs } : {}),
      unfurl_links: false,
    });
    if (!r.ok || !r.data?.ts) return { ok: false, error: r.error || 'post_failed' };
    return { ok: true, data: { ts: r.data.ts, channel: r.data.channel || channel } };
  },

  async updateMessage(token: string, channel: string, ts: string, text: string, blocks?: unknown[]): Promise<SlackApiResult> {
    return slackCall(token, 'chat.update', { channel, ts, text, ...(blocks ? { blocks } : { blocks: [] }) });
  },

  /** Granted bot scopes, read from the `x-oauth-scopes` header Slack returns on every call. */
  async grantedScopes(token: string): Promise<SlackApiResult<{ teamId?: string }>> {
    const r = await slackCall<{ team_id?: string }>(token, 'auth.test', {});
    return { ok: r.ok, error: r.error, scopes: r.scopes, data: { teamId: r.data?.team_id } };
  },
};

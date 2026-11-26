import { env } from '../config/env.js';

export type AiProviderName = 'aicredits' | 'openrouter' | 'gemini' | 'openai' | 'local-fallback';

export interface AiStatusInfo {
  provider: AiProviderName;
  baseUrl?: string;
  model: string;
  isLive: boolean;
  capabilities: {
    agentCopilot: boolean;
    standupTriage: boolean;
    roadmapDeconstructor: boolean;
    candidateScreening: boolean;
    leaveImpact: boolean;
  };
}

function stripJsonFences(raw: string): string {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

function isValidKey(value: string): boolean {
  return Boolean(value && value.trim().length > 8 && !value.includes('INSERT_') && !value.includes('your-'));
}

async function callOpenAiCompatible<T>(
  endpointUrl: string,
  apiKey: string,
  model: string,
  promptText: string,
  systemInstruction: string
): Promise<T | null> {
  const bodyBase = {
    model,
    temperature: 0.2,
    max_tokens: 2500,
    messages: [
      { role: 'system', content: `${systemInstruction}\nCRITICAL: Respond ONLY with valid raw JSON. Do not include markdown or explanations.` },
      { role: 'user', content: promptText },
    ],
  };

  // Harmony reasoning models (e.g. openai/gpt-oss-120b) conflict with response_format json_object
  // and respond much faster for structured UI JSON with low reasoning effort.
  const isGptOss = model.toLowerCase().includes('gpt-oss');
  const requestBody = isGptOss
    ? { ...bodyBase, reasoning_effort: 'low' }
    : { ...bodyBase, response_format: { type: 'json_object' } };

  let res = await fetch(endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(35000),
  });

  if (res.status === 400) {
    res = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyBase),
      signal: AbortSignal.timeout(35000),
    });
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn(`[AiService] HTTP ${res.status} from ${endpointUrl}:`, errText.slice(0, 200));
    return null;
  }
  const json = (await res.json()) as any;
  const text = json?.choices?.[0]?.message?.content;
  if (!text) {
    console.warn('[AiService] Empty message.content from provider:', JSON.stringify(json?.choices?.[0] || {}).slice(0, 200));
    return null;
  }
  return JSON.parse(stripJsonFences(text)) as T;
}

export class AiService {
  public static getStatus(): AiStatusInfo {
    let provider: AiProviderName = 'local-fallback';
    if (isValidKey(env.aiProviderApiKey)) provider = 'aicredits';
    else if (isValidKey(env.openRouterApiKey)) provider = 'openrouter';
    else if (isValidKey(env.geminiApiKey)) provider = 'gemini';
    else if (isValidKey(env.openAiApiKey)) provider = 'openai';

    return {
      provider,
      baseUrl: provider === 'aicredits' ? env.aiProviderBaseUrl : undefined,
      model: env.aiModel || 'openai/gpt-oss-120b',
      isLive: provider !== 'local-fallback',
      capabilities: {
        agentCopilot: true,
        standupTriage: true,
        roadmapDeconstructor: true,
        candidateScreening: true,
        leaveImpact: true,
      },
    };
  }

  /**
   * Calls the configured server-side LLM provider (AiCredits primary) and returns parsed JSON.
   * Returns null when no key is configured or on error so callers fall back cleanly.
   */
  public static async generateJson<T = Record<string, unknown>>(
    promptText: string,
    systemInstruction: string,
    validate?: (data: any) => boolean
  ): Promise<{ data: T; provider: AiProviderName } | null> {
    const status = this.getStatus();
    if (!status.isLive) return null;

    const accept = (data: T | null) => Boolean(data && (!validate || validate(data)));

    try {
      if (status.provider === 'aicredits') {
        const data = await callOpenAiCompatible<T>(
          `${env.aiProviderBaseUrl}/chat/completions`,
          env.aiProviderApiKey,
          status.model,
          promptText,
          systemInstruction
        );
        if (accept(data)) return { data: data as T, provider: 'aicredits' };
        if (data !== null) console.warn('[AiService] Parsed JSON failed endpoint validation:', JSON.stringify(data).slice(0, 200));
      }

      if (status.provider === 'openrouter') {
        const data = await callOpenAiCompatible<T>(
          'https://openrouter.ai/api/v1/chat/completions',
          env.openRouterApiKey,
          status.model,
          promptText,
          systemInstruction
        );
        if (accept(data)) return { data: data as T, provider: 'openrouter' };
      }

      if (status.provider === 'openai') {
        const data = await callOpenAiCompatible<T>(
          'https://api.openai.com/v1/chat/completions',
          env.openAiApiKey,
          status.model.includes('gpt') ? status.model : 'gpt-4o-mini',
          promptText,
          systemInstruction
        );
        if (accept(data)) return { data: data as T, provider: 'openai' };
      }

      if (status.provider === 'gemini') {
        const geminiModel = status.model.includes('gemini') ? status.model : 'gemini-2.5-flash';
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: `${systemInstruction}\nRespond ONLY with valid raw JSON.` }] },
              contents: [{ role: 'user', parts: [{ text: promptText }] }],
              generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
            }),
            signal: AbortSignal.timeout(15000),
          }
        );
        if (!res.ok) return null;
        const json = (await res.json()) as any;
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) return null;
        const parsed = JSON.parse(stripJsonFences(text)) as T;
        if (accept(parsed)) return { data: parsed, provider: 'gemini' };
      }
    } catch (err) {
      console.warn('[AiService] Live provider failed, using deterministic fallback:', err);
    }

    return null;
  }
}

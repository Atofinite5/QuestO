import { env } from '../config/env.js';

export type AiProviderName = 'groq' | 'aicredits' | 'openrouter' | 'gemini' | 'openai' | 'local-fallback';

export interface AiStatusInfo {
  provider: AiProviderName;
  fallbackProvider?: AiProviderName;
  baseUrl?: string;
  model: string;
  isLive: boolean;
  audioProvider: 'groq' | 'unconfigured';
  audioModel: string;
  isAudioLive: boolean;
  capabilities: {
    agentCopilot: boolean;
    standupTriage: boolean;
    roadmapDeconstructor: boolean;
    candidateScreening: boolean;
    leaveImpact: boolean;
    audioTranscription: boolean;
  };
}

export interface AudioTranscriptionResult {
  text: string;
  provider: 'groq';
  model: string;
  language?: string;
  durationSeconds?: number;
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

  const cleanKey = apiKey.trim();
  let res = await fetch(endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cleanKey}`,
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(20000),
  });

  if (res.status === 400) {
    res = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanKey}`,
      },
      body: JSON.stringify(bodyBase),
      signal: AbortSignal.timeout(20000),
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
    const chain: AiProviderName[] = [];
    if (isValidKey(env.groqApiKey)) chain.push('groq');
    if (isValidKey(env.aiProviderApiKey)) chain.push('aicredits');
    if (isValidKey(env.openRouterApiKey)) chain.push('openrouter');
    if (isValidKey(env.geminiApiKey)) chain.push('gemini');
    if (isValidKey(env.openAiApiKey)) chain.push('openai');

    const provider: AiProviderName = chain[0] || 'local-fallback';
    const fallbackProvider: AiProviderName | undefined = chain[1];
    const audioLive = isValidKey(env.groqApiKey);

    return {
      provider,
      fallbackProvider,
      baseUrl:
        provider === 'groq'
          ? env.groqBaseUrl
          : provider === 'aicredits'
          ? env.aiProviderBaseUrl
          : undefined,
      model: provider === 'groq' ? env.groqChatModel : env.aiModel || 'openai/gpt-oss-120b',
      isLive: provider !== 'local-fallback',
      audioProvider: audioLive ? 'groq' : 'unconfigured',
      audioModel: env.groqTranscribeModel || 'whisper-large-v3',
      isAudioLive: audioLive,
      capabilities: {
        agentCopilot: true,
        standupTriage: true,
        roadmapDeconstructor: true,
        candidateScreening: true,
        leaveImpact: true,
        audioTranscription: audioLive,
      },
    };
  }

  public static async transcribeAudio(params: {
    audioBase64: string;
    mimeType?: string;
    fileName?: string;
    language?: string;
    prompt?: string;
  }): Promise<AudioTranscriptionResult> {
    if (!isValidKey(env.groqApiKey)) {
      throw new Error('GROQ_API_KEY is not configured in backend/.env');
    }

    const raw = params.audioBase64.includes(',')
      ? params.audioBase64.split(',')[1]
      : params.audioBase64;
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.length === 0) {
      throw new Error('Audio payload is empty');
    }

    const mime = params.mimeType || 'audio/webm';
    const ext = mime.includes('wav')
      ? 'wav'
      : mime.includes('mp3') || mime.includes('mpeg')
      ? 'mp3'
      : mime.includes('mp4') || mime.includes('m4a')
      ? 'm4a'
      : mime.includes('ogg')
      ? 'ogg'
      : 'webm';
    const fileName = params.fileName || `audio.${ext}`;
    const model = env.groqTranscribeModel || 'whisper-large-v3';

    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mime }), fileName);
    form.append('model', model);
    form.append('response_format', 'verbose_json');
    if (params.language) form.append('language', params.language);
    if (params.prompt) form.append('prompt', params.prompt);

    const res = await fetch(`${env.groqBaseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.groqApiKey}`,
      },
      body: form,
      signal: AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Groq transcription failed (HTTP ${res.status}): ${errText.slice(0, 200)}`);
    }

    const json = (await res.json()) as any;
    return {
      text: String(json?.text || '').trim(),
      provider: 'groq',
      model,
      language: json?.language,
      durationSeconds: typeof json?.duration === 'number' ? json.duration : undefined,
    };
  }

  /**
   * Calls Groq (primary) with automatic runtime fallback to AiCredits, OpenRouter, OpenAI, and Gemini.
   * Returns null when no key is configured or all providers fail so callers fall back deterministically.
   */
  public static async generateJson<T = Record<string, unknown>>(
    promptText: string,
    systemInstruction: string,
    validate?: (data: any) => boolean
  ): Promise<{ data: T; provider: AiProviderName } | null> {
    const status = this.getStatus();
    if (!status.isLive) return null;

    const accept = (data: T | null) => Boolean(data && (!validate || validate(data)));

    const tryOpenAiCompatible = async (
      name: AiProviderName,
      url: string,
      apiKey: string,
      model: string
    ): Promise<{ data: T; provider: AiProviderName } | null> => {
      try {
        const data = await callOpenAiCompatible<T>(url, apiKey, model, promptText, systemInstruction);
        if (accept(data)) return { data: data as T, provider: name };
        if (data !== null) {
          console.warn(`[AiService:${name}] Parsed JSON failed endpoint validation:`, JSON.stringify(data).slice(0, 200));
        }
      } catch (err) {
        console.warn(`[AiService:${name}] Provider request failed, trying fallback:`, err);
      }
      return null;
    };

    if (isValidKey(env.groqApiKey)) {
      const hit = await tryOpenAiCompatible('groq', `${env.groqBaseUrl}/chat/completions`, env.groqApiKey, env.groqChatModel);
      if (hit) return hit;
    }

    if (isValidKey(env.aiProviderApiKey)) {
      const hit = await tryOpenAiCompatible('aicredits', `${env.aiProviderBaseUrl}/chat/completions`, env.aiProviderApiKey, env.aiModel || 'openai/gpt-oss-120b');
      if (hit) return hit;
    }

    if (isValidKey(env.openRouterApiKey)) {
      const hit = await tryOpenAiCompatible('openrouter', 'https://openrouter.ai/api/v1/chat/completions', env.openRouterApiKey, status.model);
      if (hit) return hit;
    }

    if (isValidKey(env.openAiApiKey)) {
      const model =
        status.model.startsWith('gpt-') || (status.model.includes('gpt') && !status.model.includes('/'))
          ? status.model
          : 'gpt-4o-mini';
      const hit = await tryOpenAiCompatible('openai', 'https://api.openai.com/v1/chat/completions', env.openAiApiKey, model);
      if (hit) return hit;
    }

    if (isValidKey(env.geminiApiKey)) {
      try {
        const geminiModel = status.model.includes('gemini') ? status.model : 'gemini-2.5-flash';
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': env.geminiApiKey.trim(),
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: `${systemInstruction}\nRespond ONLY with valid raw JSON.` }] },
              contents: [{ role: 'user', parts: [{ text: promptText }] }],
              generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
            }),
            signal: AbortSignal.timeout(15000),
          }
        );
        if (res.ok) {
          const json = (await res.json()) as any;
          const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) {
            const parsed = JSON.parse(stripJsonFences(text)) as T;
            if (accept(parsed)) return { data: parsed, provider: 'gemini' };
          }
        }
      } catch (err) {
        console.warn('[AiService:gemini] Provider request failed:', err);
      }
    }

    return null;
  }
}

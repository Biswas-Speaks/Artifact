/**
 * server/ai/providers.js
 * Provider verification, model listing, and code generation.
 *
 * Supported providers:
 *  - "gemini"  Google Generative Language API
 *  - "openai"  OpenAI Chat Completions API
 *  - "groq"    Groq Cloud API (OpenAI-compatible)
 *
 * Security:
 *  - Only fixed base URLs per provider; no user-supplied URLs (SSRF prevention)
 *  - API key goes ONLY into the Authorization / x-goog-api-key header
 *  - Raw provider errors never forwarded to the client
 */

'use strict';

// ── Fixed provider endpoints ────────────────────────────────────────────────
const ENDPOINTS = Object.freeze({
  gemini: {
    models:   'https://generativelanguage.googleapis.com/v1beta/models',
    generate: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
  },
  openai: {
    models:   'https://api.openai.com/v1/models',
    generate: 'https://api.openai.com/v1/chat/completions',
  },
  groq: {
    models:   'https://api.groq.com/openai/v1/models',
    generate: 'https://api.groq.com/openai/v1/chat/completions',
  },
  // OpenRouter: one account, many models; keys come from "Sign in with OpenRouter".
  openrouter: {
    models:   'https://openrouter.ai/api/v1/models',
    key:      'https://openrouter.ai/api/v1/key',
    generate: 'https://openrouter.ai/api/v1/chat/completions',
  },
});

const VERIFY_TIMEOUT_MS     = 20_000;
const GENERATION_TIMEOUT_MS = 60_000;

// ── Model exclude patterns ──────────────────────────────────────────────────
const GEMINI_EXCLUDE_RE = /embedding|vision|aqa|imagen|learnlm|gecko|tts|image|transcribe|lyria|robotics|deep.research|antigravity|computer.use|nano.banana|banana|omni|customtools/i;
const OPENAI_EXCLUDE_RE = /embedding|whisper|dall-e|tts|moderation|babbage|davinci|instruct|codex|audio|image|realtime|transcribe|search|live|diarize|translate/i;
const GROQ_EXCLUDE_RE   = /whisper|guard|vision|tts|embed/i;

// ── Preferred defaults ──────────────────────────────────────────────────────
const DEFAULTS = { gemini: 'gemini-3.8-flash', openai: 'gpt-4o', groq: 'llama-3.3-70b-versatile', openrouter: 'openai/gpt-4o-mini' };

// ── Friendly error mapper ───────────────────────────────────────────────────
function friendlyError(provider, status, phase) {
  const name = { gemini: 'Google Gemini', openai: 'OpenAI', groq: 'Groq', openrouter: 'OpenRouter' }[provider] || provider;
  if (provider === 'openrouter' && status === 402) return 'Your OpenRouter account is out of credit. Add credit on openrouter.ai or pick a free model.';
  if (status === 401 || status === 403) return `${name} rejected the API key — it may be invalid or revoked.`;
  if (status === 429) return `${name} rate limit or quota exceeded. Wait a moment and try again.`;
  if (status === 503 || status === 529) return `${name} is temporarily overloaded. Please try again in a few seconds.`;
  if (status === 404 && phase === 'generate') return 'The selected model was not found. Please update your model in AI Settings.';
  if (status >= 500) return `${name} is temporarily unavailable (HTTP ${status}). Try again shortly.`;
  return `Unexpected response from ${name} (HTTP ${status}).`;
}

// ── Auth headers ────────────────────────────────────────────────────────────
function authHeaders(provider, key) {
  if (provider === 'gemini') return { 'x-goog-api-key': key };
  if (provider === 'openrouter') {
    // Optional attribution headers recommended by OpenRouter.
    return { Authorization: `Bearer ${key}`, 'HTTP-Referer': process.env.SITE_URL || 'https://biswa.io', 'X-Title': 'Biswa Artifacts' };
  }
  return { Authorization: `Bearer ${key}` };
}

// ── Fetch with timeout ──────────────────────────────────────────────────────
async function fetchWithTimeout(url, opts, timeoutMs) {
  const ac    = opts.signal ? null : new AbortController();
  const signal = opts.signal ?? ac.signal;
  const timer  = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { ...opts, signal });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ── JSON output schema (used by OpenAI + Groq structured output) ────────────
const OUTPUT_SCHEMA = {
  type: 'object',
  required: ['note', 'files'],
  properties: {
    note:  { type: 'string' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        required: ['path', 'action'],
        properties: {
          path:    { type: 'string' },
          action:  { type: 'string', enum: ['create', 'replace', 'edit', 'delete'] },
          content: { type: 'string' },
          edits: {
            type: 'array',
            items: {
              type: 'object',
              required: ['find', 'replace'],
              properties: {
                find:    { type: 'string' },
                replace: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
  additionalProperties: false,
};

// ══════════════════════════════════════════════════════════════════════════
//  VERIFY KEY + FETCH MODEL LIST
// ══════════════════════════════════════════════════════════════════════════

async function verifyKey(provider, key) {
  if (!ENDPOINTS[provider]) {
    return { ok: false, error: 'Unknown provider. Choose "gemini", "openai", "groq" or "openrouter".' };
  }
  if (provider === 'openrouter') {
    // The model list is public, so check the key itself first.
    try {
      const keyResp = await fetchWithTimeout(ENDPOINTS.openrouter.key, { method: 'GET', headers: authHeaders(provider, key) }, VERIFY_TIMEOUT_MS);
      if (!keyResp.ok) return { ok: false, error: friendlyError(provider, keyResp.status, 'verify') };
    } catch (err) {
      if (err.name === 'AbortError') return { ok: false, error: 'Connection timed out while verifying the key.' };
      return { ok: false, error: 'Could not connect to OpenRouter. Check your internet connection.' };
    }
  }
  let resp;
  try {
    resp = await fetchWithTimeout(
      ENDPOINTS[provider].models,
      { method: 'GET', headers: { 'Content-Type': 'application/json', ...authHeaders(provider, key) } },
      VERIFY_TIMEOUT_MS
    );
  } catch (err) {
    if (err.name === 'AbortError') return { ok: false, error: 'Connection timed out while verifying the key.' };
    return { ok: false, error: 'Could not connect to the AI provider. Check your internet connection.' };
  }

  if (!resp.ok) return { ok: false, error: friendlyError(provider, resp.status, 'verify') };

  let body;
  try { body = await resp.json(); } catch {
    return { ok: false, error: 'Unexpected response format from the AI provider.' };
  }

  const models = extractModelIds(provider, body);
  if (models.length === 0) return { ok: false, error: 'No usable text-generation models found for this key.' };

  return { ok: true, models, default: preferredDefault(provider, models) };
}

function extractModelIds(provider, body) {
  if (provider === 'gemini') {
    const list = Array.isArray(body.models) ? body.models : [];
    return list
      .filter(m => {
        const supportsGenerate = (m.supportedGenerationMethods || []).includes('generateContent');
        return supportsGenerate && !GEMINI_EXCLUDE_RE.test(m.name || '');
      })
      .map(m => String(m.name).replace(/^models\//, ''));
  }

  if (provider === 'openai') {
    const list = Array.isArray(body.data) ? body.data : [];
    return list
      .filter(m => {
        const id = String(m.id || '');
        return !OPENAI_EXCLUDE_RE.test(id) &&
          (/^gpt-[3456]/.test(id) || /^gpt-4/.test(id) || /^gpt-5/.test(id) || /^gpt-6/.test(id) || /^o[1234]/.test(id));
      })
      .map(m => m.id)
      .sort((a, b) => {
        const score = (id) => {
          if (/^gpt-6/.test(id))       return 70;
          if (/^gpt-5\.[5-9]/.test(id)) return 65;
          if (/^gpt-5\.[3-4]/.test(id)) return 60;
          if (/^gpt-5\.[12]/.test(id))  return 55;
          if (/^gpt-5/.test(id))        return 48;
          if (/^gpt-4\.1/.test(id))     return 45;
          if (id === 'gpt-4o')          return 40;
          if (id.startsWith('gpt-4o'))  return 38;
          if (/^o[34]/.test(id))        return 35;
          if (/^o1/.test(id))           return 30;
          return 5;
        };
        const sd = score(b) - score(a);
        return sd !== 0 ? sd : a.length - b.length;
      });
  }

  if (provider === 'groq') {
    const list = Array.isArray(body.data) ? body.data : [];
    return list
      .filter(m => !GROQ_EXCLUDE_RE.test(m.id || ''))
      .map(m => m.id)
      .sort((a, b) => {
        const score = (id) => {
          if (/llama-3\.3-70b/.test(id))  return 50;
          if (/llama-3\.1-70b/.test(id))  return 48;
          if (/llama-3\.1-8b/.test(id))   return 45;
          if (/llama3-70b/.test(id))       return 43;
          if (/llama3-8b/.test(id))        return 40;
          if (/mixtral/.test(id))          return 35;
          if (/gemma2/.test(id))           return 30;
          if (/deepseek/.test(id))         return 25;
          return 10;
        };
        return score(b) - score(a);
      });
  }

  if (provider === 'openrouter') {
    const list = Array.isArray(body.data) ? body.data : [];
    const textOut = (m) => !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text');
    const isFree = (m) => /:free$/.test(m.id) || (m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0);
    const popular = /^(openai\/gpt-4o|anthropic\/claude|google\/gemini|meta-llama\/llama-3\.3|deepseek|mistralai\/mistral|qwen)/;
    return list
      .filter(m => typeof m.id === 'string' && textOut(m) && !/embed|image|audio|tts|moderation/i.test(m.id))
      .sort((a, b) => (isFree(b) - isFree(a)) || (popular.test(b.id) - popular.test(a.id)) || a.id.localeCompare(b.id))
      .map(m => m.id)
      .slice(0, 300);
  }

  return [];
}

function preferredDefault(provider, models) {
  const pref = DEFAULTS[provider];
  if (pref && models.includes(pref)) return pref;
  // Fallbacks
  const fallbacks = {
    gemini: ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.7-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite', 'gemini-pro-latest'],
    openai: ['gpt-4o', 'gpt-4.1', 'gpt-4o-mini', 'gpt-5', 'gpt-4'],
    groq:   ['llama-3.3-70b-versatile', 'llama-3.1-70b-versatile', 'llama3-70b-8192', 'mixtral-8x7b-32768'],
    openrouter: ['openai/gpt-4o-mini', 'google/gemini-2.5-flash', 'anthropic/claude-sonnet-4.5', 'meta-llama/llama-3.3-70b-instruct:free'],
  };
  for (const fb of (fallbacks[provider] || [])) {
    if (models.includes(fb)) return fb;
  }
  return models[0];
}

// ══════════════════════════════════════════════════════════════════════════
//  GENERATE CODE
// ══════════════════════════════════════════════════════════════════════════

async function generate({ provider, model, apiKey, systemPrompt, contextText, userPrompt, signal }) {
  if (!ENDPOINTS[provider]) return { ok: false, error: 'Unknown provider.' };

  let resp;
  try {
    if (provider === 'gemini') {
      resp = await callGemini({ model, apiKey, systemPrompt, contextText, userPrompt, signal });
    } else {
      // openai and groq share the same OpenAI-compatible API
      resp = await callOpenAICompat({ provider, model, apiKey, systemPrompt, contextText, userPrompt, signal });
    }
  } catch (err) {
    if (err.name === 'AbortError') return { ok: false, error: 'The generation request timed out or was cancelled.' };
    return { ok: false, error: 'Could not connect to the AI provider.' };
  }

  if (!resp.response.ok) {
    const isInvalidKey = resp.response.status === 401 || resp.response.status === 403;
    return { ok: false, error: friendlyError(provider, resp.response.status, 'generate'), invalidKey: isInvalidKey };
  }

  let body;
  try { body = await resp.response.json(); } catch {
    return { ok: false, error: 'Unexpected response format from the AI provider.' };
  }

  const raw = extractGeneratedText(provider, body);
  if (!raw) return { ok: false, error: 'The AI provider returned an empty response.' };

  return { ok: true, raw };
}

// ── Gemini ──────────────────────────────────────────────────────────────────
async function callGemini({ model, apiKey, systemPrompt, contextText, userPrompt, signal }) {
  const url = ENDPOINTS.gemini.generate.replace('{model}', encodeURIComponent(model));
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: `${contextText}\n\nUSER REQUEST:\n${userPrompt}` }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.4,
      maxOutputTokens: 8192,
    },
  };
  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders('gemini', apiKey) },
    body: JSON.stringify(body),
    signal,
  }, GENERATION_TIMEOUT_MS);
  return { response };
}

// ── OpenAI-compatible (OpenAI + Groq) ───────────────────────────────────────
async function callOpenAICompat({ provider, model, apiKey, systemPrompt, contextText, userPrompt, signal }) {
  const isReasoningModel = /^o[134]/.test(model);
  // Groq and OpenRouter don't support json_schema for every model — use json_object instead
  const isGroq = provider === 'groq' || provider === 'openrouter';

  let messages, responseFormat;

  if (isReasoningModel) {
    messages = [{
      role: 'user',
      content: `${systemPrompt}\n\n${contextText}\n\nUSER REQUEST:\n${userPrompt}\n\nRespond with ONLY valid JSON matching the output schema.`,
    }];
  } else {
    messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user',   content: `${contextText}\n\nUSER REQUEST:\n${userPrompt}` },
    ];
    // Groq uses json_object; OpenAI uses json_schema for stricter validation
    if (isGroq) {
      responseFormat = { type: 'json_object' };
    } else {
      responseFormat = {
        type: 'json_schema',
        json_schema: { name: 'biswa_ai_output', strict: true, schema: OUTPUT_SCHEMA },
      };
    }
  }

  const requestBody = {
    model,
    messages,
    ...(isReasoningModel ? {} : { temperature: 0.4 }),
    max_completion_tokens: 8192,
    ...(responseFormat ? { response_format: responseFormat } : {}),
  };

  const response = await fetchWithTimeout(ENDPOINTS[provider].generate, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(provider, apiKey) },
    body: JSON.stringify(requestBody),
    signal,
  }, GENERATION_TIMEOUT_MS);

  return { response };
}

function extractGeneratedText(provider, body) {
  if (provider === 'gemini') {
    try { return body.candidates?.[0]?.content?.parts?.[0]?.text ?? null; } catch { return null; }
  }
  // openai + groq
  try { return body.choices?.[0]?.message?.content ?? null; } catch { return null; }
}

module.exports = { verifyKey, generate, extractModelIds, preferredDefault };

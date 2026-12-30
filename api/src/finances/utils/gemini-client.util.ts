/**
 * Cliente compartido para Gemini (soporta claves estándar vía header x-goog-api-key
 * y claves Vertex Express con prefijo "AQ." vía aiplatform.googleapis.com),
 * siempre con timeout explícito.
 */

export interface GeminiGenerateOptions {
  apiKey: string;
  model: string;
  body: Record<string, unknown>;
  timeoutMs?: number;
  label?: string;
}

export async function callGeminiGenerateContent(
  options: GeminiGenerateOptions,
): Promise<string> {
  const { apiKey, model, body, timeoutMs = 30_000, label = 'Gemini' } = options;
  const serializedBody = JSON.stringify(body);

  const endpoints: Array<{ url: string; headers: Record<string, string> }> =
    apiKey.startsWith('AQ.')
      ? [
          {
            url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            headers: { 'Content-Type': 'application/json' },
          },
          {
            url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
          },
        ]
      : [
          {
            url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
          },
        ];

  let lastError = `${label} no respondió`;
  for (const ep of endpoints) {
    const res = await fetch(ep.url, {
      method: 'POST',
      headers: ep.headers,
      body: serializedBody,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.ok) {
      const payload = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText =
        payload.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('')
          .trim() || '';
      if (!rawText) {
        throw new Error(`${label} devolvió una respuesta vacía`);
      }
      return rawText;
    }

    const errBody = await res.text().catch(() => '');
    lastError = `${label} respondió estado ${res.status}${errBody ? `: ${errBody.slice(0, 200)}` : ''}`;
  }

  throw new Error(lastError);
}

const GOOGLE_TRANSLATE_API = 'https://translation.googleapis.com/language/translate/v2';
const GOOGLE_DETECT_API = 'https://translation.googleapis.com/language/translate/v2/detect';

export type DetectedLanguage = {
  language: string;
  confidence: number;
};

export type GoogleDetectResponse = {
  data?: {
    detections?: Array<Array<{
      language: string;
      confidence: number;
      isReliable?: boolean;
    }>>;
  };
  error?: { message: string };
};

export type GoogleTranslateResponse = {
  data?: {
    translations: Array<{
      translatedText: string;
      detectedSourceLanguage?: string;
    }>;
  };
  error?: { message: string };
};

function getApiKey(): string {
  const key = Deno.env.get('GOOGLE_CLOUD_TRANSLATION_API_KEY');
  if (!key) {
    throw new Error('google_translate_not_configured');
  }
  return key;
}

async function googleFetch<T>(
  url: string,
  body: unknown,
  timeoutMs = 15_000
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ ...body, key: getApiKey() }),
    });

    const data = (await response.json()) as T;

    if (!response.ok) {
      const message = (data as GoogleTranslateResponse).error?.message
        ?? `Google API error ${response.status}`;
      throw new Error(message);
    }

    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function detectLanguage(text: string): Promise<DetectedLanguage> {
  const result = await googleFetch<GoogleDetectResponse>(GOOGLE_DETECT_API, { q: text });

  const detections = result.data?.detections?.[0];
  if (!detections || detections.length === 0) {
    throw new Error('language_detection_failed');
  }

  const best = detections[0];
  return { language: best.language, confidence: best.confidence };
}

export async function translateText(
  text: string,
  targetLanguage: string,
): Promise<{ translatedText: string; detectedSourceLanguage?: string }> {
  const result = await googleFetch<GoogleTranslateResponse>(GOOGLE_TRANSLATE_API, {
    q: text,
    target: targetLanguage,
    format: 'text',
    model: 'nmt',
  });

  const translation = result.data?.translations?.[0];
  if (!translation) {
    throw new Error('translation_failed');
  }

  return {
    translatedText: translation.translatedText,
    detectedSourceLanguage: translation.detectedSourceLanguage,
  };
}

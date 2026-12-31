import { AppSettings, DraftWord, WordItem } from '../types';

interface ApiResponse {
  ok: boolean;
  error?: string;
  message?: string;
  count?: number;
  words?: WordItem[];
  word?: WordItem;
  imageUrl?: string;
  fileId?: string;
}

function normalizeUrl(url: string): string {
  return url.trim();
}

export async function apiPing(settings: AppSettings): Promise<ApiResponse> {
  const url = new URL(normalizeUrl(settings.apiUrl));
  url.searchParams.set('action', 'ping');
  url.searchParams.set('key', settings.apiKey.trim());
  const res = await fetch(url.toString(), { method: 'GET' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as ApiResponse;
}

export async function apiListWords(settings: AppSettings): Promise<WordItem[]> {
  const url = new URL(normalizeUrl(settings.apiUrl));
  url.searchParams.set('action', 'list');
  url.searchParams.set('key', settings.apiKey.trim());
  const res = await fetch(url.toString(), { method: 'GET' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as ApiResponse;
  if (!data.ok) throw new Error(data.error || '加载词库失败');
  return data.words || [];
}

async function postJson(settings: AppSettings, payload: Record<string, unknown>): Promise<ApiResponse> {
  // Use text/plain so Google Apps Script avoids CORS preflight OPTIONS failure
  const res = await fetch(normalizeUrl(settings.apiUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      ...payload,
      key: settings.apiKey.trim(),
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as ApiResponse;
  if (!data.ok) throw new Error(data.error || '请求失败');
  return data;
}

export async function apiAddWord(settings: AppSettings, draft: DraftWord): Promise<WordItem> {
  const data = await postJson(settings, { action: 'add', ...draft });
  if (!data.word) throw new Error('服务端未返回新词条');
  return data.word;
}

export async function apiUpdateWord(
  settings: AppSettings,
  id: string,
  patch: Partial<WordItem>,
): Promise<WordItem> {
  const data = await postJson(settings, { action: 'update', id, ...patch });
  if (!data.word) throw new Error('服务端未返回更新后的词条');
  return data.word;
}

export async function apiDeleteWord(settings: AppSettings, id: string): Promise<void> {
  await postJson(settings, { action: 'delete', id });
}

export async function apiUploadImage(
  settings: AppSettings,
  file: { dataUrl: string; mimeType: string; fileName: string },
): Promise<string> {
  const data = await postJson(settings, {
    action: 'upload_image',
    data: file.dataUrl,
    mimeType: file.mimeType,
    fileName: file.fileName,
  });
  if (!data.imageUrl) throw new Error('服务端未返回图片地址');
  return data.imageUrl;
}

export async function apiOcrWord(
  settings: AppSettings,
  file: { dataUrl: string; mimeType: string },
): Promise<{ es: string; zh: string; note: string; category?: '口语' | '口译' }> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(normalizeUrl(settings.apiUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: controller.signal,
      body: JSON.stringify({
        action: 'ocr_word',
        data: file.dataUrl,
        mimeType: file.mimeType,
        key: settings.apiKey.trim(),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as ApiResponse & {
      es?: string;
      zh?: string;
      note?: string;
      category?: string;
    };
    if (!data.ok) throw new Error(data.error || '识图请求失败');
    return {
      es: data.es || '',
      zh: data.zh || '',
      note: data.note || '',
      category: data.category === '口译' ? '口译' : data.category === '口语' ? '口语' : undefined,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('识图请求超时（超过 20 秒），请检查网络或确认 Apps Script 是否部署正常');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function apiParseGeminiText(
  settings: AppSettings,
  text: string,
): Promise<{ es: string; zh: string; category?: '口语' | '口译' }> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(normalizeUrl(settings.apiUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: controller.signal,
      body: JSON.stringify({
        action: 'parse_gemini_text',
        text,
        key: settings.apiKey.trim(),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as ApiResponse & {
      es?: string;
      zh?: string;
      category?: string;
    };
    if (!data.ok) throw new Error(data.error || '文本提取失败');
    return {
      es: data.es || '',
      zh: data.zh || '',
      category: data.category === '口译' ? '口译' : data.category === '口语' ? '口语' : undefined,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('提取请求超时（超过 20 秒），请稍后重试');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}

export async function apiAskGemini(
  settings: AppSettings,
  word: WordItem,
  messages: ChatMessage[],
): Promise<string> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(normalizeUrl(settings.apiUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: controller.signal,
      body: JSON.stringify({
        action: 'ask_gemini',
        word: {
          category: word.category,
          es: word.es,
          zh: word.zh,
          note: word.note,
        },
        messages,
        key: settings.apiKey.trim(),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as ApiResponse & { reply?: string };
    if (!data.ok) throw new Error(data.error || 'Gemini 回复失败');
    return data.reply || '';
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('请求超时（超过 25 秒），请稍后重试');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function apiSuggestPrompts(
  settings: AppSettings,
  word: WordItem,
): Promise<string[]> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(normalizeUrl(settings.apiUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: controller.signal,
      body: JSON.stringify({
        action: 'suggest_prompts',
        word: {
          category: word.category,
          es: word.es,
          zh: word.zh,
          note: word.note,
        },
        key: settings.apiKey.trim(),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as ApiResponse & { prompts?: string[] };
    if (!data.ok) throw new Error(data.error || '生成推荐问题失败');
    return Array.isArray(data.prompts) ? data.prompts : [];
  } finally {
    window.clearTimeout(timeoutId);
  }
}

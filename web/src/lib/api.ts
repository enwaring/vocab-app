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
): Promise<{ es: string; zh: string; note: string }> {
  const data = (await postJson(settings, {
    action: 'ocr_word',
    data: file.dataUrl,
    mimeType: file.mimeType,
  })) as ApiResponse & { es?: string; zh?: string; note?: string };
  return {
    es: data.es || '',
    zh: data.zh || '',
    note: data.note || '',
  };
}

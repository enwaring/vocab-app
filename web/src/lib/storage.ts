import { AppSettings, WordItem } from '../types';

const SETTINGS_KEY = 'vocab_app_settings_v1';
const WORDS_CACHE_KEY = 'vocab_app_words_cache_v1';

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { apiUrl: '', apiKey: '' };
    const parsed = JSON.parse(raw);
    return {
      apiUrl: typeof parsed.apiUrl === 'string' ? parsed.apiUrl : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return { apiUrl: '', apiKey: '' };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({
      apiUrl: settings.apiUrl.trim(),
      apiKey: settings.apiKey.trim(),
    }),
  );
}

export function hasValidSettings(settings: AppSettings): boolean {
  return Boolean(settings.apiUrl.trim() && settings.apiKey.trim());
}

export function loadCachedWords(): WordItem[] {
  try {
    const raw = localStorage.getItem(WORDS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedWords(words: WordItem[]): void {
  try {
    localStorage.setItem(WORDS_CACHE_KEY, JSON.stringify(words));
  } catch {
    // Ignore quota errors silently; live Google Sheet remains source of truth
  }
}

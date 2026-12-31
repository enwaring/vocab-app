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

const QUICK_PROMPTS_KEY = 'vocab_app_quick_prompts_v1';

export const DEFAULT_QUICK_PROMPTS: string[] = [
  '给 2 个情景例句并附中文翻译',
  '这个词在智利当地怎么用？',
  '有哪些近义词或容易混淆的词？',
];

export function loadQuickPrompts(): string[] {
  try {
    const raw = localStorage.getItem(QUICK_PROMPTS_KEY);
    if (!raw) return DEFAULT_QUICK_PROMPTS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cleaned = parsed.map((p) => String(p).trim()).filter(Boolean);
      return cleaned.length > 0 ? cleaned : DEFAULT_QUICK_PROMPTS;
    }
    return DEFAULT_QUICK_PROMPTS;
  } catch {
    return DEFAULT_QUICK_PROMPTS;
  }
}

export function saveQuickPrompts(prompts: string[]): void {
  const cleaned = prompts.map((p) => p.trim()).filter(Boolean);
  localStorage.setItem(QUICK_PROMPTS_KEY, JSON.stringify(cleaned));
}

const FAVORITES_KEY = 'vocab_app_favorites_v1';

export function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((id) => String(id)) : [];
  } catch {
    return [];
  }
}

export function saveFavorites(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

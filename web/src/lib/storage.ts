import { AppSettings } from '../types';

const SETTINGS_KEY = 'vocab_app_settings_v1';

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

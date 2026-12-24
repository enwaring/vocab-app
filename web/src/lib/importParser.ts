import { Category, DraftWord } from '../types';

const CHINESE_RE = /[\u4e00-\u9fff]/;

/**
 * Parse pasted lines from Google Sheets into structured DraftWord items.
 * - If a line contains TABs (e.g. copied from 口译: es \t zh \t note), map columns directly.
 * - Otherwise, auto-split mixed Spanish + Chinese cell content (e.g. from 口语).
 */
export function parseImportText(text: string, defaultCategory: Category): DraftWord[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((line) => {
    if (line.includes('\t')) {
      const parts = line.split('\t').map((p) => p.trim());
      return {
        category: defaultCategory,
        es: parts[0] || '',
        zh: parts[1] || '',
        note: parts.slice(2).join(' ').trim(),
      };
    }

    // Auto-split mixed Spanish / Chinese in one cell
    const matchIdx = line.search(CHINESE_RE);
    if (matchIdx === -1) {
      return { category: defaultCategory, es: line, zh: '', note: '' };
    }
    if (matchIdx === 0) {
      // Chinese first, try to find first Latin letter
      const latinIdx = line.search(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ¿¡]/);
      if (latinIdx === -1) {
        return { category: defaultCategory, es: '', zh: line, note: '' };
      }
      return {
        category: defaultCategory,
        es: line.slice(latinIdx).trim(),
        zh: line.slice(0, latinIdx).replace(/[:：\-–—,/，；;]+$/g, '').trim(),
        note: '',
      };
    }

    const esPart = line.slice(0, matchIdx).replace(/[:：\-–—,/，；;]+$/g, '').trim();
    const zhPart = line.slice(matchIdx).trim();
    return {
      category: defaultCategory,
      es: esPart,
      zh: zhPart,
      note: '',
    };
  });
}

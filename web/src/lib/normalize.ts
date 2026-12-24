/**
 * Normalize text for fuzzy matching:
 * strips Spanish accents and tildes (áéíóúüñ -> aeiouun) and lowercases.
 */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

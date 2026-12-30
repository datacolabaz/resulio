/**
 * Google may return a display name with the nickname repeated in brackets, e.g. "Aysel Əliyeva
 * (Aysel Əliyeva)". The repeat says nothing new, so it is dropped; a different nickname is kept.
 */
export function cleanPersonName(name: string): string;
export function cleanPersonName(name: string | null): string | null;
export function cleanPersonName(name: string | null): string | null {
  if (!name) return name;
  const trimmed = name.trim();
  const match = /^(.+?)\s*\((.+)\)$/.exec(trimmed);
  return match && match[1].trim().toLocaleLowerCase("az") === match[2].trim().toLocaleLowerCase("az") ? match[1].trim() : trimmed;
}

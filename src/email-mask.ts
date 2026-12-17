/**
 * Маскирование электронной почты по единому правилу (совпадает с EmailMasker.java):
 * 98541527@KIASREPabsolutins.ru → 98∙∙∙∙27@kiasrepabsolutins.ru
 *
 * - local.length > 4: первые 2 символа + «∙∙∙∙» + последние 2 символа
 * - local.length === 3 или 4: первые 2 символа + «∙∙∙∙»
 * - local.length <= 2: первый символ + «∙∙∙∙»
 * - домен целиком в нижнем регистре.
 */
const MASK = '∙∙∙∙'; // 4 × U+2219

export function maskEmail(raw: string): string {
  const trimmed = (raw || '').trim();
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return trimmed;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1).toLowerCase();
  const chars = [...local];
  let maskedLocal: string;
  if (chars.length > 4) {
    maskedLocal = chars.slice(0, 2).join('') + MASK + chars.slice(-2).join('');
  } else if (chars.length >= 3) {
    maskedLocal = chars.slice(0, 2).join('') + MASK;
  } else {
    maskedLocal = chars.slice(0, 1).join('') + MASK;
  }
  return `${maskedLocal}@${domain}`;
}

export function isValidEmail(raw: string): boolean {
  const s = (raw || '').trim();
  return s.length > 0 && s.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

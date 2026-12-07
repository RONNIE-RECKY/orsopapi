export const DEFAULT_DIAL_CODE = '256';

const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * Normalises local and international input to E.164. Local numbers ("0772 123456"
 * or "772123456") are assumed to belong to `dialCode`. Returns null if the input
 * cannot be a valid number.
 */
export function normalizePhone(input: string, dialCode = DEFAULT_DIAL_CODE): string | null {
  const trimmed = input.trim();
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (hasPlus) {
    digits = `+${digits}`;
  } else if (digits.startsWith('00')) {
    digits = `+${digits.slice(2)}`;
  } else if (digits.startsWith(dialCode) && digits.length > dialCode.length + 7) {
    digits = `+${digits}`;
  } else if (digits.startsWith('0')) {
    digits = `+${dialCode}${digits.slice(1)}`;
  } else {
    digits = `+${dialCode}${digits}`;
  }

  if (!E164.test(digits)) return null;
  if (digits.startsWith('+256') && digits.length !== 13) return null;
  return digits;
}

export function isValidPhone(input: string, dialCode = DEFAULT_DIAL_CODE): boolean {
  return normalizePhone(input, dialCode) !== null;
}

/** "+256772123456" -> "+256 772 123 456" */
export function formatPhone(e164: string): string {
  const m = /^\+(256|254|255|250)(\d{3})(\d{3})(\d{3})$/.exec(e164);
  if (!m) return e164;
  return `+${m[1]} ${m[2]} ${m[3]} ${m[4]}`;
}

export function maskPhone(e164: string): string {
  if (e164.length < 7) return e164;
  return `${e164.slice(0, 7)}•••${e164.slice(-3)}`;
}

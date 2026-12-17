import { REGION } from "./defaults.js";

/** Normalise a WhatsApp number to E.164 digits. UAE mobile formats are accepted by default; other numbers need an explicit +country code. */
export function normalizeWhatsappNumber(input, { countryCode = REGION.phoneCountryCode } = {}) {
  const raw = String(input ?? "").trim();
  if (!raw) return { ok: false, error: "Enter a WhatsApp number." };
  if (!/^[+\d\s().-]+$/.test(raw)) return { ok: false, error: "A phone number can contain only digits, spaces and + ( ) . -" };
  let digits = raw.replace(/\D/g, "");
  const explicitInternational = raw.startsWith("+") || digits.startsWith("00");
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (!explicitInternational) {
    if (digits.startsWith(countryCode)) { /* already has the country code */ }
    else if (digits.startsWith("0")) digits = `${countryCode}${digits.slice(1)}`;
    else digits = `${countryCode}${digits}`;
  }
  if (digits.startsWith(REGION.phoneCountryCode)) {
    const national = digits.slice(REGION.phoneCountryCode.length);
    if (!/^5\d{8}$/.test(national)) return { ok: false, error: "Enter a UAE mobile number, for example 050 123 4567." };
  } else if (!/^\d{8,15}$/.test(digits)) {
    return { ok: false, error: "Enter the number with its country code, for example +44 7700 900123." };
  }
  return { ok: true, e164: `+${digits}`, digits };
}

export function whatsappLink(digits, message) {
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

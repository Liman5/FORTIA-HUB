import {getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode} from "libphonenumber-js/max";

import {PhoneNumber} from "libphonenumber-js/core";
import metadata from "libphonenumber-js/metadata.max.json";

export const DEFAULT_REGISTRATION_COUNTRY: CountryCode = "TG";

const telephoneCharacters = /^\+?[0-9\s().-]+$/;

function cleanedPhone(value: unknown) {
  if (typeof value !== "string" || value.length > 40) return null;
  let text = value.trim();
  if (!text || !telephoneCharacters.test(text)) return null;
  // An international number pasted with the usual 00 prefix is equivalent to +.
  if (text.startsWith("00")) text = "+" + text.slice(2);
  return text;
}

function parsedPhone(value: unknown, country?: CountryCode) {
  const text = cleanedPhone(value);
  if (!text || (!country && !text.startsWith("+"))) return undefined;
  try {
    return parsePhoneNumberFromString(text, {defaultCountry: country, extract: false});
  } catch { return undefined; }
}

/** Validate internationally against numbering metadata, not actual ownership or activity. */
export function normalizeRegistrationPhone(value: unknown): string | null {
  const phone = parsedPhone(value);
  return phone?.country && !phone.ext && phone.isValid() && /^\+[1-9]\d{7,14}$/.test(phone.number)
    ? phone.number : null;
}


/** Return the country of the NUMBER (not residence or nationality), only when
 * the numbering plan identifies it uniquely. A shared plan can validate in
 * several countries; do not attribute those numbers to its default country. */
const countriesByCallingCode = new Map<string, CountryCode[]>();
for (const country of getCountries()) {
  const code = getCountryCallingCode(country);
  countriesByCallingCode.set(code, [...(countriesByCallingCode.get(code) || []), country]);
}
export function registrationPhoneCountry(value: unknown): string | null {
  const parsed = parsedPhone(value);
  if (!parsed || parsed.ext || !parsed.isValid() || !/^\+[1-9]\d{7,14}$/.test(parsed.number)) return null;
  const candidates = (countriesByCallingCode.get(parsed.countryCallingCode) || []).filter(country => {
    try {
      const specific = new PhoneNumber(parsed.number, metadata);
      specific.country = country;
      return specific.isValid();
    } catch { return false; }
  });
  return candidates.length === 1 ? candidates[0] : null;
}

/** A national entry must correspond to the selected country. International paste can select its own country. */
export function parseRegistrationPhoneEntry(value: string, country: CountryCode): {
  normalized: string | null;
  country: CountryCode;
  national: string;
  isInternational: boolean;
  possible: boolean;
} {
  const text = cleanedPhone(value);
  const international = !!text?.startsWith("+");
  const parsed = parsedPhone(value, country);
  const actualCountry = international && parsed?.country ? parsed.country : country;
  const valid = !!parsed?.country && !parsed.ext && parsed.isValid() &&
    (international || parsed.country === country) && /^\+[1-9]\d{7,14}$/.test(parsed.number);
  return {
    normalized: valid ? parsed.number : null,
    country: actualCountry,
    national: international && parsed?.country ? parsed.formatNational() : value,
    isInternational: international,
    possible: !!parsed?.isPossible(),
  };
}

export function registrationCountryOptions() {
  const displayNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["fr"], {type:"region"}) : undefined;
  return getCountries().map(country => ({
    country,
    name: displayNames?.of(country) || country,
    code: "+" + getCountryCallingCode(country),
  })).sort((a,b) => a.name.localeCompare(b.name,"fr"));
}

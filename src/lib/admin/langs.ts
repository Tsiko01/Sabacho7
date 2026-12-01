export const ADMIN_LANGS = [
  { code: "en", label: "English", short: "EN" },
  { code: "ka", label: "ქართული", short: "KA" },
  { code: "ru", label: "Русский", short: "RU" },
  { code: "uk", label: "Українська", short: "UK" },
] as const;
export type AdminLang = (typeof ADMIN_LANGS)[number]["code"];

/** Field key for a language: base key for English, `<key>_<lang>` otherwise (the site's convention). */
export const langKey = (base: string, lang: AdminLang) =>
  lang === "en" ? base : `${base}_${lang}`;

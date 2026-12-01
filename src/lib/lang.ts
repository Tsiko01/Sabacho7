/**
 * Language detection shared by the server and the browser.
 *
 * The chosen language is stored in a cookie (in addition to localStorage) so the server renders
 * the page in that language from the first byte. Before this, every non-English visitor got an
 * English page that re-rendered in Georgian/Russian/Ukrainian (with a different font) right after
 * hydration — a full-page reflow that made the page jump under the reader.
 */
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

export const LANG_CODES = ["en", "ka", "ru", "uk"] as const;
export type LangCode = (typeof LANG_CODES)[number];
export const LANG_COOKIE = "sabacho-lang";

export function normalizeLang(value: string | null | undefined): LangCode {
  return (LANG_CODES as readonly string[]).includes(value ?? "") ? (value as LangCode) : "en";
}

function readBrowserCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

/** True when the visitor has already chosen a language that the server can see. */
export function hasLangCookie(): boolean {
  return readBrowserCookie(LANG_COOKIE) !== undefined;
}

export function writeLangCookie(lang: LangCode): void {
  if (typeof document === "undefined") return;
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
}

/** The request's language: the cookie on the server, the same cookie in the browser. */
export const getInitialLang = createIsomorphicFn()
  .server((): LangCode => normalizeLang(getCookie(LANG_COOKIE)))
  .client((): LangCode => normalizeLang(readBrowserCookie(LANG_COOKIE)));

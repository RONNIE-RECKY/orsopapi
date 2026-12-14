export interface ClientInfo {
  userAgent?: string;
  /** What the app calls the device, e.g. "Tecno Spark 10" or "iPhone". */
  device?: string;
}

const OS_PATTERNS: [RegExp, string][] = [
  [/Android/, 'Android'],
  [/iPhone|iPad|iOS/, 'iOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'Mac'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

const BROWSER_PATTERNS: [RegExp, string][] = [
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const match = (ua: string, patterns: [RegExp, string][]) => patterns.find(([re]) => re.test(ua))?.[1];

/** A short, human label for a signed-in device, shown in the "where you're signed in" list. */
export function deviceLabel({ userAgent, device }: ClientInfo): string {
  const named = device
    ?.replace(/[^\p{L}\p{N} .,'()+-]/gu, '')
    .trim()
    .slice(0, 60);
  if (named) return named;
  if (!userAgent) return 'Unknown device';

  const os = match(userAgent, OS_PATTERNS);
  const browser = match(userAgent, BROWSER_PATTERNS);
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? 'Unknown device';
}

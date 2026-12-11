/** Release version of the web app, inlined at build time from apps/web/package.json (P15). */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0';

/** Public privacy notice (rendered from docs/PRIVACY.md, P15). */
export const PRIVACY_NOTICE_PATH = '/privacy';

/**
 * Redaction for error reports (OPS-13, P14) — the web twin of the API's `error-reporter.ts`:
 * token-, JWT- and email-shaped substrings and sensitive query values never leave the app.
 */
const SECRET_PATTERNS: [RegExp, string][] = [
  [/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]'],
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[JWT]'],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[GITHUB_TOKEN]'],
  [/\bglpat-[A-Za-z0-9_-]{16,}\b/g, '[GITLAB_TOKEN]'],
  [/\blin_(api|oauth)_[A-Za-z0-9]{16,}\b/g, '[LINEAR_TOKEN]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]'],
  [/([?&#](?:token|code|state|ticket|access_token|refresh_token)=)[^&\s"']+/gi, '$1[REDACTED]'],
];

const SENSITIVE_KEY =
  /^(authorization|cookie|set-cookie|password|secret|token|access_?token|refresh_?token|api_?key|code|state)$/i;

export function scrubText(value: string): string {
  return SECRET_PATTERNS.reduce((text, [pattern, to]) => text.replace(pattern, to), value);
}

function scrubDeep(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : scrubDeep(v, depth + 1);
  }
  return out;
}

/** Sentry `beforeSend`: request reduced to method + path, user to id, no breadcrumbs/extra. */
export function scrubEvent<T extends Record<string, unknown>>(event: T): T {
  const copy: Record<string, unknown> = { ...event };
  const request = copy.request as Record<string, unknown> | undefined;
  if (request) {
    copy.request = {
      method: request.method,
      url: typeof request.url === 'string' ? request.url.split(/[?#]/)[0] : undefined,
    };
  }
  const user = copy.user as { id?: unknown } | undefined;
  copy.user = typeof user?.id === 'string' ? { id: user.id } : undefined;
  delete copy.breadcrumbs;
  delete copy.extra;
  delete copy.server_name;
  return scrubDeep(copy) as T;
}

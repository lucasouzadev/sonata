// Privacy filters for Sentry and PostHog (docs/specs/2026-12-20-observability.md).
// Rule: nothing the person records, names or types leaves the device. No audio, take or project name,
// note, query string, hash or id. Pure functions, no SDK import, so they are unit-tested on their own.

export type AppEnv = 'production' | 'preview';

/** Vercel says `production`, `preview` or `development`; anything that is not production is preview. */
export function appEnvFrom(vercelEnv: string | undefined): AppEnv {
  return vercelEnv === 'production' ? 'production' : 'preview';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A path segment that names one record (uuid, nanoid, number) rather than a screen. */
function isId(segment: string): boolean {
  if (UUID.test(segment)) return true;
  if (/^\d+$/.test(segment)) return true;
  // Random ids: long-ish and mixing letters with digits or `_`/`-`. Screen names are plain words.
  return segment.length >= 6 && /[0-9_-]/.test(segment) && /[a-z]/i.test(segment);
}

/**
 * Turns any URL or path into its screen: no origin, query, hash or ids.
 * `https://sonata.ponto.club/p/abc123XYZ?c=k9?x#t` → `/p/:id`.
 */
export function normalizePath(input: string | undefined | null): string {
  if (!input) return '/';
  let path: string;
  try {
    path = new URL(input, 'https://x.invalid').pathname;
  } catch {
    path = input.split(/[?#]/)[0] ?? '/';
  }
  const parts = path.split('/').map((s) => {
    let decoded = s;
    try {
      decoded = decodeURIComponent(s);
    } catch {
      /* keep raw */
    }
    return decoded && isId(decoded) ? ':id' : s;
  });
  return parts.join('/') || '/';
}

/** Error text can quote what was pasted: links, e-mails and long tokens become markers. */
export function redactText(text: string | undefined | null, max = 200): string {
  if (!text) return '';
  return text
    .replace(/\b(?:https?|wss?):\/\/\S+/gi, '<url>')
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '<email>')
    .replace(/\b(?:www\.)?[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|be|club|app|tv|io|br)\/\S*/gi, '<url>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '<token>')
    .slice(0, max);
}

type Rec = Record<string, unknown>;

/** Sentry v11 `dataCollection`: nothing about the person or the request is collected. */
export const NO_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  stackFrameVariables: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false }
} as const;

const URL_KEYS = ['url', 'http.url', 'url.full', 'http.target', 'url.path', 'sentry.origin_url'];
const DROP_ATTRS = /^(url\.query|url\.fragment|http\.query|http\.fragment|user\.|client\.address|http\.request\.header|http\.response\.header)/;

function scrubAttributes(attrs: Rec | undefined): Rec | undefined {
  if (!attrs) return attrs;
  const out: Rec = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (DROP_ATTRS.test(k)) continue;
    if (URL_KEYS.includes(k) && typeof v === 'string') out[k] = normalizePath(v);
    else if (typeof v === 'string') out[k] = redactText(v, 300);
    else out[k] = v;
  }
  return out;
}

/** Sentry error event: keep type, frames, tags we set, release/env; drop the person and the request. */
export function scrubSentryEvent<E extends object>(event: E): E {
  const e = event as unknown as Rec;
  delete e.user;
  delete e.request;
  delete e.extra;
  delete e.server_name;
  if (typeof e.message === 'string') e.message = redactText(e.message);
  if (typeof e.transaction === 'string') e.transaction = normalizePath(e.transaction);
  const values = (e.exception as { values?: Rec[] } | undefined)?.values ?? [];
  for (const v of values) {
    if (typeof v.value === 'string') v.value = redactText(v.value);
    const frames = (v.stacktrace as { frames?: Rec[] } | undefined)?.frames ?? [];
    for (const f of frames) {
      delete f.vars;
      if (typeof f.abs_path === 'string') f.abs_path = stripQuery(f.abs_path);
      if (typeof f.filename === 'string') f.filename = stripQuery(f.filename);
    }
  }
  if (Array.isArray(e.breadcrumbs)) {
    e.breadcrumbs = (e.breadcrumbs as Rec[]).filter((b) => keepBreadcrumb(b)).map((b) => scrubBreadcrumb(b));
  }
  const contexts = e.contexts as Rec | undefined;
  if (contexts) {
    // Keep runtime facts (browser, os, device class, trace); drop anything app code may have put there.
    e.contexts = pick(contexts, ['browser', 'os', 'device', 'trace', 'runtime', 'culture', 'app']);
  }
  return event;
}

/** Bundle file paths keep their name and lose any query (cache busters, tokens). */
function stripQuery(path: string): string {
  return path.split(/[?#]/)[0] ?? path;
}

function pick(obj: Rec, keys: string[]): Rec {
  const out: Rec = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out;
}

/** Console lines and UI text can carry what the person typed: never sent. */
export function keepBreadcrumb(b: object): boolean {
  const r = b as Rec;
  const category = String(r.category ?? '');
  return category === 'navigation' || category === 'fetch' || category === 'xhr' || category === 'sentry.event';
}

export function scrubBreadcrumb<B extends object>(b: B): B {
  const r = b as unknown as Rec;
  delete r.message;
  const data = r.data as Rec | undefined;
  if (data) {
    const out: Rec = {};
    for (const key of ['from', 'to', 'url']) {
      if (typeof data[key] === 'string') out[key] = normalizePath(data[key] as string);
    }
    for (const key of ['method', 'status_code']) if (key in data) out[key] = data[key];
    r.data = out;
  }
  return b;
}

/** Spans (tracing): screen-level names and URL attributes only. */
export function scrubSpan<S extends { name: string; attributes?: Rec }>(span: S): S {
  span.name = scrubSpanName(span.name);
  span.attributes = scrubAttributes(span.attributes) as S['attributes'];
  return span;
}

/** `GET https://api.x/v1/resolve?url=…` → `GET /v1/resolve`; `/v/abc123` → `/p/:id`. */
export function scrubSpanName(name: string): string {
  const m = /^([A-Z]+)\s+(\S+)$/.exec(name);
  if (m) return `${m[1]} ${normalizePath(m[2])}`;
  if (name.startsWith('/') || /^https?:\/\//.test(name)) return normalizePath(name);
  return redactText(name, 120);
}

/** Logs: fixed messages only; attributes go through the same filter as spans. */
export function scrubLog<L extends { message: unknown; attributes?: Rec }>(log: L): L {
  if (typeof log.message === 'string') log.message = redactText(log.message, 300) as L['message'];
  log.attributes = scrubAttributes(log.attributes) as L['attributes'];
  return log;
}

const PH_URL_PROPS = ['$current_url', '$pathname', '$referrer', '$initial_referrer', '$initial_current_url', '$prev_pageview_pathname'];
const PH_DROP_PROPS = /^(\$ip|\$set|\$set_once|\$el_text|\$elements|\$initial_person_info|\$referring_domain|\$initial_referring_domain|\$search_engine|utm_|\$initial_utm_|gclid|fbclid|\$raw_user_agent)/;

/** PostHog event: URL-ish properties become the screen path; text, elements, IP and campaign data go. */
export function scrubPosthogEvent<E extends { properties?: Rec; $set?: unknown; $set_once?: unknown } | null>(event: E): E {
  if (!event) return event;
  delete (event as Rec).$set;
  delete (event as Rec).$set_once;
  const props = event.properties ?? {};
  const out: Rec = {};
  for (const [k, v] of Object.entries(props)) {
    if (PH_DROP_PROPS.test(k)) continue;
    if (PH_URL_PROPS.includes(k)) {
      out[k] = typeof v === 'string' && v !== '$direct' ? normalizePath(v) : v;
      continue;
    }
    out[k] = v;
  }
  event.properties = out;
  return event;
}

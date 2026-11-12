import { createHash } from "node:crypto";

type ApiRequest = {
  method?: string;
  body?: unknown;
};

type ApiResponse = {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
  end: () => void;
};

type UpstreamOutcome =
  | { data: Record<string, unknown> }
  | { status: number; error: string; retryAfter?: string };

export type OverpassRequestOptions = {
  totalBudgetMs?: number;
  attemptTimeoutMs?: number;
  wait?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  schedule?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  cancelSchedule?: (timer: ReturnType<typeof setTimeout>) => void;
};

const MAX_QUERY_BYTES = 256 * 1024;
const RETRYABLE_STATUSES = new Set([406, 429, 502, 503, 504]);
const TOTAL_BUDGET_MS = 24_000;
const ATTEMPT_TIMEOUT_MS = 7_000;
const DEFAULT_ENDPOINT = "https://overpass-api.de/api/interpreter";
const DEFAULT_FALLBACK = "https://lz4.overpass-api.de/api/interpreter";
const DEFAULT_FALLBACK_2 = "https://overpass.kumi.systems/api/interpreter";
const CACHE_TTL_MS = 8 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const cache = new Map<string, { data: Record<string, unknown>; expiresAt: number }>();

function cacheGet(key: string): Record<string, unknown> | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.data;
}

function cacheSet(key: string, data: Record<string, unknown>) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

function hashQuery(query: string): string {
  return createHash("sha256").update(query).digest("hex");
}

function configuredEndpoint(value: string | undefined, fallback: string): string {
  const endpoint = value || fallback;
  const parsed = new URL(endpoint);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/api/interpreter" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("Overpass endpoint configuration is invalid");
  }
  return parsed.toString();
}

function sendJson(res: ApiResponse, status: number, body: Record<string, unknown>) {
  res.status(status);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(JSON.stringify(body));
}

function getQueryCategory(query: string): string {
  if (/indoor|entrance|building:part/i.test(query)) return "indoor";
  if (/building/i.test(query)) return "buildings";
  if (/highway/i.test(query)) return "roads";
  if (/waterway/i.test(query)) return "waterways";
  if (/natural.*water/i.test(query)) return "water";
  if (/railway/i.test(query)) return "railways";
  if (/forest|wood|grass|park/i.test(query)) return "green-spaces";
  return "other";
}

function mirrorLabel(endpoint: string): string {
  return new URL(endpoint).host;
}

function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function fetchFromMirror(
  endpoint: string,
  query: string,
  timeoutMs: number,
  schedule: NonNullable<OverpassRequestOptions["schedule"]> = setTimeout,
  cancelSchedule: NonNullable<OverpassRequestOptions["cancelSchedule"]> = clearTimeout,
): Promise<UpstreamOutcome> {
  const controller = new AbortController();
  let timeout!: ReturnType<typeof setTimeout>;
  const request = (async (): Promise<UpstreamOutcome> => {
    try {
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "User-Agent": "MapForge/0.1.0 (https://mapforge-3d-explorer.vercel.app)",
        },
        body: query,
        signal: controller.signal,
      });
      const responseText = await upstream.text();

      if (!upstream.ok) {
        const retryAfter = upstream.headers.get("retry-after") ?? undefined;
        return {
          status: upstream.status,
          error: upstream.status === 429
            ? "Overpass rate limited this request."
            : upstream.status === 504
              ? "The Overpass mirror timed out."
              : `The Overpass mirror returned HTTP ${upstream.status}.`,
          retryAfter,
        };
      }

      let data: unknown;
      try {
        data = JSON.parse(responseText);
      } catch {
        return { status: 502, error: "Overpass returned malformed JSON." };
      }
      if (
        !data ||
        typeof data !== "object" ||
        !Array.isArray((data as { elements?: unknown }).elements)
      ) {
        return { status: 502, error: "Overpass returned an invalid map data response." };
      }
      return { data: data as Record<string, unknown> };
    } catch (error) {
      const timedOut =
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError");
      return {
        status: timedOut ? 504 : 502,
        error: timedOut
          ? "The Overpass mirror timed out."
          : "The Overpass mirror could not be reached.",
      };
    }
  })();
  const timeoutPromise = new Promise<UpstreamOutcome>((resolve) => {
    timeout = schedule(() => {
      controller.abort();
      resolve({ status: 504, error: "The Overpass mirror timed out." });
    }, timeoutMs);
  });
  try {
    return await Promise.race([request, timeoutPromise]);
  } finally {
    cancelSchedule(timeout);
  }
}

export async function requestOverpass(
  query: string,
  endpoints: string[],
  options: OverpassRequestOptions = {},
): Promise<UpstreamOutcome> {
  const totalBudgetMs = Math.min(options.totalBudgetMs ?? TOTAL_BUDGET_MS, TOTAL_BUDGET_MS);
  const attemptTimeoutMs = Math.min(options.attemptTimeoutMs ?? ATTEMPT_TIMEOUT_MS, ATTEMPT_TIMEOUT_MS);
  const wait = options.wait ?? sleep;
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? setTimeout;
  const cancelSchedule = options.cancelSchedule ?? clearTimeout;
  const startedAt = now();
  const deadline = startedAt + totalBudgetMs;
  const category = getQueryCategory(query);
  const failures: Array<Extract<UpstreamOutcome, { status: number }>> = [];
  const selectedEndpoints = endpoints.slice(0, 3);

  for (const [index, endpoint] of selectedEndpoints.entries()) {
    const remaining = deadline - now();
    if (remaining <= 0) break;
    const remainingAttempts = selectedEndpoints.length - index;
    const deadlineReserve = remaining * 0.1;
    const fairShareTimeout = (remaining - deadlineReserve) / remainingAttempts;
    const timeoutMs = Math.min(attemptTimeoutMs, fairShareTimeout);
    if (timeoutMs <= 0) break;
    const mirror = mirrorLabel(endpoint);
    const attemptStartedAt = now();
    const outcome = await fetchFromMirror(endpoint, query, timeoutMs, schedule, cancelSchedule);
    const elapsedMs = now() - attemptStartedAt;

    if ("data" in outcome) {
      console.info("Overpass request succeeded", {
        mirror,
        elapsedMs,
        status: 200,
        category,
      });
      return outcome;
    }

    failures.push(outcome);
    console.warn("Overpass mirror request failed", {
      mirror,
      elapsedMs,
      status: outcome.status,
      category,
    });

    if (!RETRYABLE_STATUSES.has(outcome.status)) return outcome;

    if (outcome.status === 429 && outcome.retryAfter) {
      const retryDelay = parseRetryAfter(outcome.retryAfter, now());
      if (retryDelay !== undefined) {
        const remainingAfterResponse = deadline - now();
        if (retryDelay >= remainingAfterResponse) {
          break;
        }
        await wait(retryDelay);
      }
    }
  }

  const rateLimited = failures.some((failure) => failure.status === 429);
  const timedOut = failures.some((failure) => failure.status === 504);
  const unavailable = failures.every((failure) => failure.status === 502);
  const invalidResponse = failures.some((failure) =>
    /malformed JSON|invalid map data response/i.test(failure.error),
  );
  if (rateLimited) {
    return {
      status: 429,
      error: "Overpass rate limited the request. Please wait before retrying.",
      retryAfter: failures.find((failure) => failure.status === 429)?.retryAfter,
    };
  }
  if (timedOut) {
    return {
      status: 504,
      error: "Overpass mirrors timed out before the request budget expired. Try a smaller map area or retry.",
    };
  }
  if (invalidResponse) {
    return { status: 502, error: "Overpass mirrors returned invalid map data. Please retry shortly." };
  }
  if (unavailable) {
    return { status: 502, error: "Overpass mirrors could not be reached. Please retry shortly." };
  }
  return {
    status: 503,
    error: failures.length === 0
      ? "The Overpass request exceeded its time budget. Try again."
      : "Overpass mirrors are unavailable. Please retry shortly.",
  };
}

export default async function overpass(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "Use POST to submit an Overpass query." });
  }

  const query = typeof req.body === "string"
    ? req.body
    : req.body && typeof req.body === "object" && "query" in req.body
      ? (req.body as { query: unknown }).query
      : undefined;
  if (typeof query !== "string" || !query.trim()) {
    return sendJson(res, 400, { error: "A non-empty Overpass query string is required." });
  }
  if (new TextEncoder().encode(query).byteLength > MAX_QUERY_BYTES) {
    return sendJson(res, 413, { error: "The Overpass query exceeds the 256 KB limit." });
  }

  const cacheKey = hashQuery(query);
  const cached = cacheGet(cacheKey);
  if (cached) return sendJson(res, 200, cached);

  let endpoints: string[];
  try {
    endpoints = [
      configuredEndpoint(process.env.OVERPASS_API_URL, DEFAULT_ENDPOINT),
      configuredEndpoint(process.env.OVERPASS_FALLBACK_URL, DEFAULT_FALLBACK),
      configuredEndpoint(process.env.OVERPASS_FALLBACK_URL_2, DEFAULT_FALLBACK_2),
    ].filter((endpoint, index, list) => list.indexOf(endpoint) === index);
  } catch {
    return sendJson(res, 500, { error: "Overpass endpoint configuration is invalid." });
  }

  const outcome = await requestOverpass(query, endpoints);
  if ("data" in outcome) {
    cacheSet(cacheKey, outcome.data);
    return sendJson(res, 200, outcome.data);
  }
  if (outcome.retryAfter) res.setHeader("Retry-After", outcome.retryAfter);
  return sendJson(res, outcome.status, { error: outcome.error });
}

import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import overpass, { requestOverpass } from "../api/overpass.ts";
import { readFile } from "node:fs/promises";

type MockResponse = {
  statusCode?: number;
  headers: Record<string, string>;
  body?: string;
  status(code: number): MockResponse;
  setHeader(name: string, value: string): void;
  send(body: string): void;
  end(): void;
};

function createResponse(): MockResponse {
  return {
    headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    send(body) { this.body = body; },
    end() {},
  };
}

const originalFetch = globalThis.fetch;
const originalPrimary = process.env.OVERPASS_API_URL;
const originalFallback = process.env.OVERPASS_FALLBACK_URL;
const originalFallback2 = process.env.OVERPASS_FALLBACK_URL_2;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalPrimary === undefined) delete process.env.OVERPASS_API_URL;
  else process.env.OVERPASS_API_URL = originalPrimary;
  if (originalFallback === undefined) delete process.env.OVERPASS_FALLBACK_URL;
  else process.env.OVERPASS_FALLBACK_URL = originalFallback;
  if (originalFallback2 === undefined) delete process.env.OVERPASS_FALLBACK_URL_2;
  else process.env.OVERPASS_FALLBACK_URL_2 = originalFallback2;
});

describe("Overpass API proxy", () => {
  test("accepts POST queries and returns valid upstream map data", async () => {
    let forwardedBody = "";
    process.env.OVERPASS_API_URL = "https://overpass.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://fallback.example/api/interpreter";
    globalThis.fetch = async (_input, init) => {
      forwardedBody = String(init?.body);
      return new Response(JSON.stringify({ elements: [{ id: 1 }] }), { status: 200 });
    };

    const response = createResponse();
    await overpass({ method: "POST", body: "[out:json];out;" }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(forwardedBody, "[out:json];out;");
    assert.deepEqual(JSON.parse(response.body ?? "{}"), { elements: [{ id: 1 }] });
    assert.equal(response.headers["Content-Type"], "application/json; charset=utf-8");
  });

  test("returns clear method and body errors without contacting upstream", async () => {
    globalThis.fetch = async () => { throw new Error("fetch should not be called"); };
    const methodResponse = createResponse();
    await overpass({ method: "GET" }, methodResponse);
    assert.equal(methodResponse.statusCode, 405);
    assert.equal(methodResponse.headers.Allow, "POST");

    const bodyResponse = createResponse();
    await overpass({ method: "POST", body: "" }, bodyResponse);
    assert.equal(bodyResponse.statusCode, 400);
    assert.match(bodyResponse.body ?? "", /non-empty Overpass query/);
  });

  test("falls back on a failed upstream and reports unavailable services", async () => {
    process.env.OVERPASS_API_URL = "https://overpass.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://fallback.example/api/interpreter";
    const query = `fallback-query-${Date.now()}-${Math.random()}`;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) throw new Error("primary unavailable");
      return new Response(JSON.stringify({ elements: [] }), { status: 200 });
    };
    const response = createResponse();
    await overpass({ method: "POST", body: query }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(calls, 2);

    globalThis.fetch = async () => { throw new Error("all upstreams unavailable"); };
    const failedResponse = createResponse();
    await overpass({ method: "POST", body: `${query}-failed` }, failedResponse);
    assert.equal(failedResponse.statusCode, 502);
    assert.match(failedResponse.body ?? "", /could not be reached/);
  });

  test("hashes cache keys with Node crypto and serves repeated queries from cache", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ elements: [{ id: `cached-${calls}` }] }), { status: 200 });
    };
    const query = `cache-query-${Date.now()}-${Math.random()}`;
    const firstResponse = createResponse();
    const secondResponse = createResponse();

    await overpass({ method: "POST", body: query }, firstResponse);
    await overpass({ method: "POST", body: query }, secondResponse);

    assert.equal(firstResponse.statusCode, 200);
    assert.equal(secondResponse.statusCode, 200);
    assert.equal(calls, 1);
    assert.deepEqual(JSON.parse(secondResponse.body ?? "{}"), JSON.parse(firstResponse.body ?? "{}"));
  });

  test("falls through after an upstream 406 and does not send an Accept header", async () => {
    process.env.OVERPASS_API_URL = "https://overpass.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://fallback.example/api/interpreter";
    const query = `not-acceptable-query-${Date.now()}-${Math.random()}`;
    const requestHeaders: Headers[] = [];
    let calls = 0;
    globalThis.fetch = async (_input, init) => {
      calls += 1;
      requestHeaders.push(new Headers(init?.headers));
      if (calls === 1) return new Response("Not Acceptable", { status: 406 });
      return new Response(JSON.stringify({ elements: [] }), { status: 200 });
    };
    const response = createResponse();

    await overpass({ method: "POST", body: query }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(calls, 2);
    assert.equal(requestHeaders[0].has("accept"), false);
    assert.equal(requestHeaders[1].has("accept"), false);
    assert.match(requestHeaders[0].get("user-agent") ?? "", /^MapForge\//);
  });

  test("reports mixed mirror failures as a clear service error", async () => {
    process.env.OVERPASS_API_URL = "https://primary.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://fallback.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL_2 = "https://fallback-2.example/api/interpreter";
    const query = `mixed-failure-query-${Date.now()}-${Math.random()}`;
    globalThis.fetch = async (input) => {
      if (String(input).includes("fallback.example")) {
        return new Response("temporarily overloaded", { status: 503 });
      }
      throw new Error("upstream connection refused");
    };
    const response = createResponse();

    await overpass({ method: "POST", body: query }, response);

    assert.equal(response.statusCode, 503);
    assert.match(response.body ?? "", /Overpass mirrors are unavailable/);
    assert.doesNotMatch(response.body ?? "", /The Overpass mirror could not be reached/);
  });

  test("reports an upstream HTTP 504 as a retryable timeout", async () => {
    process.env.OVERPASS_API_URL = "https://timeout-primary.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://timeout-fallback.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL_2 = "https://timeout-third.example/api/interpreter";
    globalThis.fetch = async () => new Response("Gateway Timeout", { status: 504 });
    const response = createResponse();
    await overpass({ method: "POST", body: `timeout-${Date.now()}` }, response);
    assert.equal(response.statusCode, 504);
    assert.match(response.body ?? "", /timed out/);
  });

  test("rejects malformed upstream JSON with a clear gateway error", async () => {
    process.env.OVERPASS_API_URL = "https://malformed.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://malformed-fallback.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL_2 = "https://malformed-third.example/api/interpreter";
    globalThis.fetch = async () => new Response("<html>busy</html>", { status: 200 });
    const response = createResponse();
    await overpass({ method: "POST", body: `malformed-${Date.now()}` }, response);
    assert.equal(response.statusCode, 502);
    assert.match(response.body ?? "", /invalid map data/i);
  });

  test("uses the LZ4 Overpass mirror as a default fallback", async () => {
    delete process.env.OVERPASS_API_URL;
    delete process.env.OVERPASS_FALLBACK_URL;
    delete process.env.OVERPASS_FALLBACK_URL_2;
    const query = `default-mirror-query-${Date.now()}-${Math.random()}`;
    const endpoints: string[] = [];
    globalThis.fetch = async (input) => {
      endpoints.push(String(input));
      throw new Error("upstream unavailable");
    };
    const response = createResponse();

    await overpass({ method: "POST", body: query }, response);

    assert.equal(response.statusCode, 502);
    assert.ok(endpoints.includes("https://overpass-api.de/api/interpreter"));
    assert.ok(endpoints.includes("https://lz4.overpass-api.de/api/interpreter"));
    assert.ok(endpoints.includes("https://overpass.kumi.systems/api/interpreter"));
    assert.ok(!endpoints.includes("https://overpass.openstreetmap.ru/api/interpreter"));
  });

  test("times out one mirror and fails over without starting unnecessary parallel requests", async () => {
    process.env.OVERPASS_API_URL = "https://slow.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://fast.example/api/interpreter";
    const query = `hedged-query-${Date.now()}-${Math.random()}`;
    const called: string[] = [];
    let primarySignal: AbortSignal | undefined;
    globalThis.fetch = async (input, init) => {
      const endpoint = String(input);
      called.push(endpoint);
      if (endpoint.includes("slow.example")) {
        primarySignal = init?.signal as AbortSignal;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        });
      }
      return new Response(JSON.stringify({ elements: [{ id: 7 }] }), { status: 200 });
    };
    const outcome = await requestOverpass(query, [
      "https://slow.example/api/interpreter",
      "https://fast.example/api/interpreter",
      "https://unused.example/api/interpreter",
    ], { totalBudgetMs: 200, attemptTimeoutMs: 20 });

    assert.deepEqual(outcome, { data: { elements: [{ id: 7 }] } });
    assert.deepEqual(called, [
      "https://slow.example/api/interpreter",
      "https://fast.example/api/interpreter",
    ]);
    assert.equal(primarySignal?.aborted, true);
  });

  test("stays within the overall budget when every mirror times out", async () => {
    const called: string[] = [];
    globalThis.fetch = async (input, init) => {
      called.push(String(input));
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        );
      });
    };
    const started = Date.now();
    const outcome = await requestOverpass("ways", [
      "https://timeout-1.example/api/interpreter",
      "https://timeout-2.example/api/interpreter",
      "https://timeout-3.example/api/interpreter",
    ], { totalBudgetMs: 80, attemptTimeoutMs: 30 });

    assert.equal(outcome.status, 504);
    assert.ok(Date.now() - started < 250);
    assert.equal(called.length, 3);
  });

  test("deterministically attempts and aborts all mirrors within the allocated deadline", async () => {
    let clock = 0;
    let timerId = 0;
    const called: string[] = [];
    const signals: AbortSignal[] = [];
    const clearedTimers: ReturnType<typeof setTimeout>[] = [];
    globalThis.fetch = async (input, init) => {
      called.push(String(input));
      const signal = init?.signal as AbortSignal;
      signals.push(signal);
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        );
      });
    };

    const outcome = await requestOverpass("deterministic timeout query", [
      "https://timeout-1.example/api/interpreter",
      "https://timeout-2.example/api/interpreter",
      "https://timeout-3.example/api/interpreter",
    ], {
      totalBudgetMs: 80,
      attemptTimeoutMs: 30,
      now: () => clock,
      schedule: (callback, delayMs) => {
        clock += delayMs;
        callback();
        return { timerId: ++timerId } as unknown as ReturnType<typeof setTimeout>;
      },
      cancelSchedule: (timer) => clearedTimers.push(timer),
    });

    assert.equal(outcome.status, 504);
    assert.equal(called.length, 3);
    assert.ok(signals.every((signal) => signal.aborted));
    assert.equal(clearedTimers.length, 3);
    assert.ok(clock <= 80);
  });

  test("honors Retry-After before failing over from a rate-limited mirror", async () => {
    const waits: number[] = [];
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) return new Response("Rate limited", {
        status: 429,
        headers: { "Retry-After": "2" },
      });
      return new Response(JSON.stringify({ elements: [] }), { status: 200 });
    };
    const result = await requestOverpass("rate-limited", [
      "https://limited.example/api/interpreter",
      "https://available.example/api/interpreter",
    ], {
      totalBudgetMs: 5000,
      wait: async (milliseconds) => { waits.push(milliseconds); },
    });

    assert.deepEqual(result, { data: { elements: [] } });
    assert.deepEqual(waits, [2000]);
    assert.equal(calls, 2);
  });

  test("the browser calls only the same-origin proxy and resets loading in finally", async () => {
    const app = await readFile(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
    const client = await readFile(new URL("../src/services/overpassClient.ts", import.meta.url), "utf8");
    const optionalLayers = await readFile(new URL("../src/services/optionalOverpassLayers.ts", import.meta.url), "utf8");
    const buildingQuery = await readFile(new URL("../src/services/buildingOverpass.ts", import.meta.url), "utf8");
    const proxy = await readFile(new URL("../api/overpass.ts", import.meta.url), "utf8");
    assert.match(client, /fetcher\("\/api\/overpass"/);
    assert.doesNotMatch(client, /https:\/\/overpass-(?:api\.de|kumi\.systems)\/api\/interpreter/);
    assert.doesNotMatch(app, /https:\/\/overpass-(?:api\.de|kumi\.systems)\/api\/interpreter/);
    assert.match(app, /finally\s*\{[\s\S]*?setIsFetchingBuildings\(false\)/);
    assert.match(app, /if \(controller\.signal\.aborted\)[\s\S]*?setBuildStatus\(""\)/);
    assert.match(buildingQuery, /way\["building"\].*out tags geom/);
    assert.doesNotMatch(buildingQuery, /relation\["building"\]/);
    assert.match(optionalLayers, /relation\["building"\]/);
    assert.match(optionalLayers, /nwr\["indoor"~/);
    assert.match(optionalLayers, /nwr\["building:part"\]/);
    assert.match(optionalLayers, /case "roads"/);
    assert.match(optionalLayers, /case "greenSpaces"/);
    assert.match(optionalLayers, /case "water"/);
    assert.match(optionalLayers, /case "waterways"/);
    assert.match(optionalLayers, /case "forests"/);
    assert.match(optionalLayers, /case "railways"/);
    assert.match(proxy, /TOTAL_BUDGET_MS = 24_000/);
    assert.match(proxy, /ATTEMPT_TIMEOUT_MS = 7_000/);
    assert.match(proxy, /endpoints\.slice\(0, 3\)/);
    assert.match(app, /setBuildStatus\("Loading optional map layers\.\.\."\);[\s\S]*?optionalLayerLoaderRef\.current\.load/);
    assert.match(app, /generationPhase === "optional"[\s\S]*?"Loading optional layers"/);
    assert.doesNotMatch(app, /p = p \+ \(85 - p\)/);
    assert.match(app, /Cancel generation/);
    assert.match(optionalLayers, /nwr\["level"\]/);
    assert.match(app, /createGenerationWorkflow/);
    assert.match(app, /const handleDone = \(data\) => \{[\s\S]*?generationWorkflowRef\.current\.isRunning \|\| requestInFlightRef\.current\) return;[\s\S]*?requestControllerRef\.current\?\.abort\(\)/);
    assert.match(app, /const retryIndoorData = async \(\) => \{[\s\S]*?optionalLayerLoaderRef\.current\.retry/);

    const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
    assert.equal(config.framework, "vite");
    assert.equal(config.outputDirectory, "dist");
    assert.equal(config.functions["api/overpass.ts"].maxDuration, 30);
    assert.equal(config.rewrites, undefined);
  });
});

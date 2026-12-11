import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import overpass from "../api/overpass.ts";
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

describe("Overpass API proxy", { concurrency: false }, () => {
  test("accepts POST queries and returns valid upstream map data", async () => {
    let forwardedBody = "";
    process.env.OVERPASS_API_URL = "https://six-oh-six-primary.example/api/interpreter";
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
    process.env.OVERPASS_API_URL = "https://six-oh-six-primary.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://six-oh-six-fallback.example/api/interpreter";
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
    process.env.OVERPASS_API_URL = "https://mixed-primary.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://mixed-fallback.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL_2 = "https://mixed-fallback-2.example/api/interpreter";
    const query = `mixed-failure-query-${Date.now()}-${Math.random()}`;
    globalThis.fetch = async (input) => {
      if (String(input).includes("mixed-fallback")) {
        return new Response("temporarily overloaded", { status: 503 });
      }
      throw new Error("upstream connection refused");
    };
    const response = createResponse();

    await overpass({ method: "POST", body: query }, response);

    assert.equal(response.statusCode, 503);
    assert.match(response.body ?? "", /All Overpass mirrors are temporarily unavailable/);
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
    assert.match(response.body ?? "", /(?:malformed.*(?:JSON|map data)|HTML error page)/i);
  });

  test("rejects empty upstream responses instead of treating them as empty map data", async () => {
    process.env.OVERPASS_API_URL = "https://empty.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://empty-fallback.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL_2 = "https://empty-third.example/api/interpreter";
    globalThis.fetch = async () => new Response("   ", { status: 200 });
    const response = createResponse();
    await overpass({ method: "POST", body: `empty-${Date.now()}` }, response);
    assert.equal(response.statusCode, 502);
    assert.match(response.body ?? "", /malformed or invalid map data/i);
  });

  test("falls back when an upstream returns an HTTP 200 API error without elements", async () => {
    process.env.OVERPASS_API_URL = "https://blocked.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://working.example/api/interpreter";
    const query = `api-error-query-${Date.now()}`;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: "Queries are permanently banned." }), { status: 200 });
      }
      return new Response(JSON.stringify({ elements: [{ type: "way", id: 42 }] }), { status: 200 });
    };
    const response = createResponse();
    await overpass({ method: "POST", body: query }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(calls, 2);
    assert.deepEqual(JSON.parse(response.body ?? "{}").elements, [{ type: "way", id: 42 }]);
  });

  test("uses a regional endpoint and a second public mirror by default", async () => {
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
    assert.ok(endpoints.includes("https://ovp.dresel.systems/api/interpreter"));
    assert.ok(endpoints.includes("https://overpass.private.coffee/api/interpreter"));
    assert.ok(!endpoints.some((endpoint) => /overpass-api\.de|overpass\.kumi\.systems|maps\.mail\.ru/.test(endpoint)));
  });

  test("deduplicates concurrent identical proxy requests", async () => {
    process.env.OVERPASS_API_URL = "https://dedupe.example/api/interpreter";
    const query = `concurrent-cache-${Date.now()}-${Math.random()}`;
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    globalThis.fetch = async () => {
      calls += 1;
      await gate;
      return new Response(JSON.stringify({ elements: [{ type: "way", id: 10 }] }), { status: 200 });
    };
    const first = createResponse();
    const second = createResponse();
    const pending = [
      overpass({ method: "POST", body: query }, first),
      overpass({ method: "POST", body: query }, second),
    ];
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    await Promise.all(pending);
    assert.equal(calls, 1);
    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);
    assert.deepEqual(JSON.parse(first.body ?? "{}"), JSON.parse(second.body ?? "{}"));
  });

  test("starts a fallback mirror before the slow primary reaches its timeout", async () => {
    process.env.OVERPASS_API_URL = "https://slow.example/api/interpreter";
    process.env.OVERPASS_FALLBACK_URL = "https://fast.example/api/interpreter";
    const query = `hedged-query-${Date.now()}-${Math.random()}`;
    const called: string[] = [];
    globalThis.fetch = async (input, init) => {
      const endpoint = String(input);
      called.push(endpoint);
      if (endpoint.includes("slow.example")) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        });
      }
      return new Response(JSON.stringify({ elements: [{ id: 7 }] }), { status: 200 });
    };
    const response = createResponse();

    await overpass({ method: "POST", body: query }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body ?? "{}").elements, [{ id: 7 }]);
    assert.ok(called.includes("https://slow.example/api/interpreter"));
    assert.ok(called.includes("https://fast.example/api/interpreter"));
  });

  test("the browser calls only the same-origin proxy and resets loading in finally", async () => {
    const app = await readFile(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
    const client = await readFile(new URL("../src/services/overpassClient.ts", import.meta.url), "utf8");
    assert.match(client, /fetcher\("\/api\/overpass"/);
    assert.doesNotMatch(client, /https:\/\/overpass-(?:api\.de|kumi\.systems)\/api\/interpreter/);
    assert.doesNotMatch(app, /https:\/\/overpass-(?:api\.de|kumi\.systems)\/api\/interpreter/);
    assert.match(app, /finally\s*\{[\s\S]*?setIsFetchingBuildings\(false\)/);
    assert.match(app, /if \(controller\.signal\.aborted\)[\s\S]*?setBuildStatus\(""\)/);
    assert.match(app, /const query = `\[out:json\]\[timeout:15\]/);
    assert.match(app, /function createOptionalLayersQuery\(bbox: string\)/);
    assert.match(app, /const extrasQuery = createOptionalLayersQuery\(bbox\)/);
    assert.match(app, /function createOptionalLayersQuery\(bbox: string\)[\s\S]*?nwr\["indoor"/);
    assert.match(app, /setStep\(2\);[\s\S]*?const extrasQuery/);
    assert.match(app, /Failed optional layers: \$\{OPTIONAL_LAYER_LABELS\.join/);
    assert.match(app, /optionalOnly \? "cached building footprints"/);
    assert.match(app, /Map data request timed out after 40 seconds/);
    assert.match(app, /aria-valuenow=\{Math\.round\(buildProgress\)\}/);
    assert.doesNotMatch(app, /p = p \+ \(85 - p\)/);
    assert.match(app, /Cancel generation/);
    assert.doesNotMatch(app, /nwr\["level"\]/);
    assert.match(app, /createGenerationWorkflow/);
    assert.match(app, /const handleDone = \(data\) => \{[\s\S]*?if \(generationWorkflowRef\.current\.isRunning\) return;[\s\S]*?requestControllerRef\.current\?\.abort\(\)/);
    assert.match(app, /const retryIndoorData = \(\) => runGeneration/);

    const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
    assert.equal(config.framework, "vite");
    assert.equal(config.outputDirectory, "dist");
    assert.equal(config.functions["api/overpass.ts"].maxDuration, 30);
    assert.equal(config.rewrites, undefined);
  });
});

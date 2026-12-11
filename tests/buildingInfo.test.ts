import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createBuildingInfoHandler } from "../api/building-info.ts";
import type { BuildingInfoProvider } from "../api/buildingInfoProvider.ts";

type MockResponse = {
  statusCode?: number;
  headers: Record<string, string>;
  body?: string;
  status(code: number): MockResponse;
  setHeader(name: string, value: string): void;
  send(body: string): void;
};

function createResponse(): MockResponse {
  return {
    headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    send(body) { this.body = body; },
  };
}

const originalEnabled = process.env.BUILDING_INFO_API_ENABLED;
const originalUrl = process.env.BUILDING_INFO_API_URL;
const originalKey = process.env.BUILDING_INFO_API_KEY;
afterEach(() => {
  if (originalEnabled === undefined) delete process.env.BUILDING_INFO_API_ENABLED;
  else process.env.BUILDING_INFO_API_ENABLED = originalEnabled;
  if (originalUrl === undefined) delete process.env.BUILDING_INFO_API_URL;
  else process.env.BUILDING_INFO_API_URL = originalUrl;
  if (originalKey === undefined) delete process.env.BUILDING_INFO_API_KEY;
  else process.env.BUILDING_INFO_API_KEY = originalKey;
});

const identity = {
  osmType: "way",
  osmId: 1234,
  latitude: 37.77,
  longitude: -122.42,
  address: "1 Market Street, San Francisco",
  metadata: { building: "commercial", name: "Mapped Tower", height: "40" },
};

describe("building information API adapter", { concurrency: false }, () => {
  test("reports an unconfigured provider without fabricating external details", async () => {
    delete process.env.BUILDING_INFO_API_URL;
    delete process.env.BUILDING_INFO_API_KEY;
    process.env.BUILDING_INFO_API_ENABLED = "true";
    const handler = createBuildingInfoHandler();
    const response = createResponse();
    await handler({ method: "POST", body: { identity } }, response);
    const body = JSON.parse(response.body ?? "{}");
    assert.equal(response.statusCode, 200);
    assert.equal(body.status, "unavailable");
    assert.equal(body.information, null);
    assert.match(body.message, /No building information provider is configured/);
  });

  test("honors the server-side disabled setting", async () => {
    process.env.BUILDING_INFO_API_ENABLED = "false";
    const handler = createBuildingInfoHandler(() => { throw new Error("disabled provider must not initialize"); });
    const response = createResponse();
    await handler({ method: "POST", body: { identity } }, response);
    assert.equal(JSON.parse(response.body ?? "{}").status, "disabled");
  });

  test("validates OSM identity and rejects invalid coordinates", async () => {
    const handler = createBuildingInfoHandler(() => ({ name: "test", getBuildingInformation: async () => null }));
    const response = createResponse();
    await handler({ method: "POST", body: { identity: { ...identity, latitude: 120 } } }, response);
    assert.equal(response.statusCode, 400);
    assert.match(response.body ?? "", /valid OSM building identity/);
  });

  test("normalizes provider results and caches by OSM type and ID", async () => {
    process.env.BUILDING_INFO_API_ENABLED = "true";
    process.env.BUILDING_INFO_API_URL = "https://provider.example/api";
    process.env.BUILDING_INFO_API_KEY = "server-secret-test-value";
    let calls = 0;
    let receivedIdentity: unknown;
    const provider: BuildingInfoProvider = {
      name: "Documented fixture adapter",
      async getBuildingInformation(received) {
        calls += 1;
        receivedIdentity = received;
        return {
          name: "Tower",
          address: "1 Market Street",
          buildingType: "Office",
          heightMeters: 40,
          floorCount: 12,
          description: "Test building record",
          source: "Fixture provider",
          externalUrl: "https://provider.example/buildings/1234",
        };
      },
    };
    const handler = createBuildingInfoHandler(() => provider);
    const first = createResponse();
    const second = createResponse();
    await handler({ method: "POST", body: { identity } }, first);
    await handler({ method: "POST", body: { identity } }, second);

    assert.equal(calls, 1);
    assert.deepEqual(receivedIdentity, identity);
    assert.equal(JSON.parse(first.body ?? "{}").information.floorCount, 12);
    assert.equal(JSON.parse(second.body ?? "{}").cached, true);
    assert.doesNotMatch(first.body ?? "", /server-secret-test-value/);
  });

  test("handles missing and malformed provider responses", async () => {
    process.env.BUILDING_INFO_API_ENABLED = "true";
    const provider: BuildingInfoProvider = { name: "empty", getBuildingInformation: async () => ({ unknown: "shape" } as never) };
    const handler = createBuildingInfoHandler(() => provider);
    const response = createResponse();
    await handler({ method: "POST", body: { identity: { ...identity, osmId: 1235 } } }, response);
    assert.equal(JSON.parse(response.body ?? "{}").status, "unavailable");
  });

  test("turns provider failures into a readable gateway response", async () => {
    process.env.BUILDING_INFO_API_ENABLED = "true";
    const provider: BuildingInfoProvider = {
      name: "unreachable",
      getBuildingInformation: async () => { throw new Error("private provider detail"); },
    };
    const handler = createBuildingInfoHandler(() => provider);
    const response = createResponse();
    await handler({ method: "POST", body: { identity: { ...identity, osmId: 1237 } } }, response);
    assert.equal(response.statusCode, 502);
    assert.match(response.body ?? "", /provider could not be reached/);
    assert.doesNotMatch(response.body ?? "", /private provider detail/);
  });

  test("rejects non-HTTPS external links from provider data", async () => {
    process.env.BUILDING_INFO_API_ENABLED = "true";
    const provider: BuildingInfoProvider = {
      name: "unsafe-link",
      getBuildingInformation: async () => ({ name: "Known building", externalUrl: "javascript:alert(1)" }),
    };
    const handler = createBuildingInfoHandler(() => provider);
    const response = createResponse();
    await handler({ method: "POST", body: { identity: { ...identity, osmId: 1236 } } }, response);
    assert.equal(JSON.parse(response.body ?? "{}").information.externalUrl, undefined);
  });
});

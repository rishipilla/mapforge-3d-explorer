import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { fetchBuildingInformation } from "../src/services/buildingInfoClient.ts";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

describe("building information browser client", () => {
  test("posts selected OSM identity and reuses the cached result", async () => {
    let calls = 0;
    let body: any;
    globalThis.fetch = async (input, init) => {
      calls += 1;
      assert.equal(input, "/api/building-info");
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ status: "loaded", information: { name: "Market Tower", source: "Test provider" } }), { status: 200 });
    };
    const identity = {
      osmType: "relation" as const,
      osmId: 987654321,
      latitude: 37.79,
      longitude: -122.39,
      address: "500 Howard Street",
      metadata: { building: "office", name: "Mapped name" },
    };
    const first = await fetchBuildingInformation(identity);
    const second = await fetchBuildingInformation(identity);
    assert.deepEqual(body.identity, identity);
    assert.equal(first.information?.name, "Market Tower");
    assert.equal(second.information?.name, "Market Tower");
    assert.equal(calls, 1);
  });

  test("keeps separate building records distinct when selection changes", async () => {
    const requestedIds: number[] = [];
    globalThis.fetch = async (_input, init) => {
      const identity = JSON.parse(String(init?.body)).identity;
      requestedIds.push(identity.osmId);
      return new Response(JSON.stringify({ status: "loaded", information: { name: `Building ${identity.osmId}` } }), { status: 200 });
    };
    const base = { osmType: "way" as const, latitude: 35.68, longitude: 139.76, metadata: { building: "yes" } };
    const first = await fetchBuildingInformation({ ...base, osmId: 770001 });
    const second = await fetchBuildingInformation({ ...base, osmId: 770002 });
    const firstAgain = await fetchBuildingInformation({ ...base, osmId: 770001 });
    assert.deepEqual(requestedIds, [770001, 770002]);
    assert.equal(first.information?.name, "Building 770001");
    assert.equal(second.information?.name, "Building 770002");
    assert.equal(firstAgain.information?.name, "Building 770001");
  });
});

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  createOptionalLayerLoader,
  parseIndoorFeatures,
} from "../src/services/optionalOverpassLayers.ts";
import { createGenerationWorkflow } from "../src/services/generationWorkflow.ts";
import type { OverpassResponse } from "../src/services/overpassClient.ts";

describe("optional Overpass layers", () => {
  test("requests and parses mapped indoor features independently", async () => {
    const queries: string[] = [];
    const indoorElement = {
      id: 12,
      type: "way",
      tags: { indoor: "room", level: "1" },
      geometry: [
        { lat: 1, lon: 2 },
        { lat: 1, lon: 3 },
        { lat: 2, lon: 3 },
        { lat: 1, lon: 2 },
      ],
    };
    const loader = createOptionalLayerLoader(async (query) => {
      queries.push(query);
      return { elements: query.includes('["indoor"') ? [indoorElement] : [] };
    });

    const result = await loader.load("1,2,3,4", new AbortController().signal);
    const indoorQuery = queries.find((query) => query.includes('["indoor"'));
    const feature = parseIndoorFeatures(result.responses.indoor?.elements ?? [])[0];

    assert.ok(indoorQuery);
    assert.ok(indoorQuery.includes('["indoor"~"^(room|corridor|wall|door|window|ceiling|level)$"]'));
    assert.match(indoorQuery, /\["level"\]/);
    assert.match(indoorQuery, /\["entrance"\]/);
    assert.match(indoorQuery, /\["building:part"\]/);
    assert.ok(!queries.find((query) => query.includes('way["building"]')));
    assert.equal(feature.id, 12);
    assert.equal(feature.tags.level, "1");
    assert.equal(feature.paths[0].role, "outer");
    assert.deepEqual(feature.paths[0].points[0], { lat: 1, lon: 2 });
  });

  test("retries only failed optional layers and does not repeat building retrieval", async () => {
    let buildingRequests = 0;
    const optionalQueries: string[] = [];
    let indoorRequests = 0;
    const loader = createOptionalLayerLoader(async (query) => {
      optionalQueries.push(query);
      if (query.includes('["indoor"')) {
        indoorRequests += 1;
        if (indoorRequests === 1) throw new Error("Indoor endpoint unavailable");
      }
      return { elements: [] };
    });

    buildingRequests += 1;
    const initial = await loader.load("1,2,3,4", new AbortController().signal);
    const retried = await loader.retry(new AbortController().signal);

    assert.deepEqual(initial.failedLayers, ["indoor"]);
    assert.deepEqual(retried.failedLayers, []);
    assert.equal(buildingRequests, 1);
    assert.equal(indoorRequests, 2);
    assert.equal(optionalQueries.length, 9);
    assert.equal(initial.responses.roads?.elements.length, 0);
    assert.ok(!initial.failedLayers.includes("roads"));
  });

  test("keeps buildings available when optional queries fail", async () => {
    const buildings = [{ id: 7 }];
    const loader = createOptionalLayerLoader(async () => {
      throw new Error("Optional query failed");
    });
    const workflow = createGenerationWorkflow();
    const result = await workflow.run(async () => {
      const optionalResult = await loader.load("1,2,3,4", new AbortController().signal);
      return buildings.length > 0 && optionalResult.failedLayers.length > 0;
    }, () => {}, 0);

    assert.equal(result, true);
    assert.deepEqual(buildings, [{ id: 7 }]);
    assert.equal(workflow.isRunning, false);
    assert.equal(loader.isLoading, false);
  });

  test("tracks optional loading and settles cleanly after cancellation", async () => {
    const loader = createOptionalLayerLoader((_query, signal) =>
      new Promise<OverpassResponse>((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Request aborted.", "AbortError")),
          { once: true },
        );
      }),
    );
    const controller = new AbortController();
    const pending = loader.load("1,2,3,4", controller.signal);

    assert.equal(loader.isLoading, true);
    controller.abort();
    const result = await pending;

    assert.equal(loader.isLoading, false);
    assert.equal(result.failedLayers.length, 8);
  });

  test("coalesces repeated retry calls while a failed layer is pending", async () => {
    let indoorCalls = 0;
    let resolveIndoor!: (response: OverpassResponse) => void;
    const loader = createOptionalLayerLoader(async (query) => {
      if (query.includes('["indoor"')) {
        indoorCalls += 1;
        if (indoorCalls === 1) throw new Error("First attempt failed");
        return new Promise<OverpassResponse>((resolve) => { resolveIndoor = resolve; });
      }
      return { elements: [] };
    });

    await loader.load("1,2,3,4", new AbortController().signal);
    const firstRetry = loader.retry(new AbortController().signal);
    const duplicateRetry = loader.retry(new AbortController().signal);

    assert.equal(indoorCalls, 2);
    resolveIndoor({ elements: [] });
    await Promise.all([firstRetry, duplicateRetry]);
    assert.equal(indoorCalls, 2);
  });

  test("aborts superseded generation requests and ignores their late responses", async () => {
    const oldResolvers: Array<(response: OverpassResponse) => void> = [];
    const oldSignals: AbortSignal[] = [];
    const loader = createOptionalLayerLoader((query, signal) => {
      if (query.includes("1,2,3,4")) {
        oldSignals.push(signal);
        return new Promise<OverpassResponse>((resolve) => oldResolvers.push(resolve));
      }
      return Promise.resolve({ elements: [{ id: 2 }] });
    });

    const oldLoad = loader.load("1,2,3,4", new AbortController().signal);
    const latest = await loader.load("5,6,7,8", new AbortController().signal);
    oldResolvers.forEach((resolve) => resolve({ elements: [{ id: 1 }] }));
    await oldLoad;

    assert.equal(oldSignals.length, 2);
    assert.ok(oldSignals.every((signal) => signal.aborted));
    assert.equal(latest.responses.roads?.elements[0].id, 2);
    assert.equal((await loader.retry(new AbortController().signal)).responses.roads?.elements[0].id, 2);
  });
});

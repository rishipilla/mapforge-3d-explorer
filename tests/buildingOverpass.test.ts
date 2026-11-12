import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  buildBuildingWaysQuery,
  parseBuildingWays,
} from "../src/services/buildingOverpass.ts";

describe("building Overpass query", () => {
  test("queries building ways only with tags and geometry", () => {
    const query = buildBuildingWaysQuery("17.38,78.45,17.39,78.46");
    assert.match(query, /way\["building"\]/);
    assert.match(query, /out tags geom/);
    assert.doesNotMatch(query, /relation/);
    assert.doesNotMatch(query, /highway|indoor|natural|railway/);
  });

  test("parses valid building ways and ignores empty or invalid results", () => {
    const valid = {
      id: 1,
      type: "way",
      tags: { building: "yes" },
      geometry: [
        { lat: 1, lon: 2 },
        { lat: 1, lon: 3 },
        { lat: 2, lon: 3 },
        { lat: 1, lon: 2 },
      ],
    };
    const parsed = parseBuildingWays([
      valid,
      valid,
      { ...valid, id: 2, type: "relation" },
      { ...valid, id: 3, geometry: [{ lat: 1, lon: 2 }] },
      { ...valid, id: 4, tags: {} },
    ]);

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].id, 1);
    assert.deepEqual(parsed[0].geometry?.[0], { lat: 1, lng: 2 });
    assert.deepEqual(parseBuildingWays([]), []);
  });
});

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { validateOverpassBounds } from "../src/services/overpassBounds.ts";

describe("Overpass bounding-box validation", () => {
  test("normalizes a valid small area into the expected Overpass bbox", () => {
    assert.deepEqual(
      validateOverpassBounds({ south: 17.38, west: 78.45, north: 17.39, east: 78.46 }),
      { valid: true, bbox: "17.38,78.45,17.39,78.46" },
    );
  });

  test("rejects invalid coordinates and empty bounds", () => {
    assert.equal(
      validateOverpassBounds({ south: 18, west: 78, north: 17, east: 79 }).valid,
      false,
    );
    assert.equal(
      validateOverpassBounds({ south: -90, west: 78, north: 17, east: 79 }).valid,
      false,
    );
    assert.equal(
      validateOverpassBounds({ south: 17, west: 78, north: 17, east: 79 }).valid,
      false,
    );
  });

  test("rejects excessively large map selections", () => {
    const result = validateOverpassBounds({
      south: 17,
      west: 78,
      north: 18,
      east: 79,
    });
    assert.equal(result.valid, false);
    if (!result.valid) assert.match(result.error, /too large/);
  });
});

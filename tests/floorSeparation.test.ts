import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  FLOOR_SEPARATION_DEFAULT,
  FLOOR_SEPARATION_MAX,
  FLOOR_SEPARATION_MIN,
  getExplodedRoofOffset,
  getFloorBaseY,
} from "../src/three/floorSeparation.ts";

describe("exploded floor separation", () => {
  test("uses a 100% default and clamps to the requested slider range", () => {
    assert.equal(FLOOR_SEPARATION_DEFAULT, 1);
    assert.equal(FLOOR_SEPARATION_MIN, 0.25);
    assert.equal(FLOOR_SEPARATION_MAX, 2);
    assert.equal(getFloorBaseY(3, 2, 3, 10, true), 21);
  });

  test("keeps full building floor positions assembled at every separation value", () => {
    for (const ratio of [FLOOR_SEPARATION_MIN, FLOOR_SEPARATION_DEFAULT, FLOOR_SEPARATION_MAX]) {
      assert.equal(getFloorBaseY(4, 3, 2.8, ratio, false), 11.2);
    }
  });

  test("scales separation consistently across different heights and floor counts", () => {
    for (const [height, floors] of [[8, 2], [24, 8], [90, 30]]) {
      const floorHeight = height / floors;
      for (const ratio of [FLOOR_SEPARATION_MIN, FLOOR_SEPARATION_DEFAULT, FLOOR_SEPARATION_MAX]) {
        const positions = Array.from({ length: floors }, (_, index) =>
          getFloorBaseY(index, index, floorHeight, ratio, true)
        );
        for (let index = 1; index < positions.length; index += 1) {
          assert.ok(positions[index] > positions[index - 1], "floors retain their original bottom-to-top order");
          const gapBetweenFloorOrigins = positions[index] - positions[index - 1];
          assert.ok(Math.abs(gapBetweenFloorOrigins - floorHeight * (1 + ratio)) < 1e-9);
        }
        assert.ok(getExplodedRoofOffset(floors, floorHeight, ratio) > 0);
      }
    }
  });
});

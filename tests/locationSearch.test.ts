import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { searchNominatim } from "../src/services/locationSearch.ts";

describe("Nominatim location search", () => {
  test("returns the validated Hyderabad place and coordinates", async () => {
    let requestedUrl = "";
    const place = await searchNominatim(
      "Hyderabad, Telangana, India",
      new AbortController().signal,
      async (input) => {
        requestedUrl = String(input);
        return new Response(JSON.stringify([{
          lat: "17.360589",
          lon: "78.4740613",
          display_name: "Hyderabad, Telangana, India",
        }]), { status: 200 });
      },
    );

    assert.equal(new URL(requestedUrl).searchParams.get("q"), "Hyderabad, Telangana, India");
    assert.equal(place.name, "Hyderabad, Telangana, India");
    assert.equal(place.lat, 17.360589);
    assert.equal(place.lon, 78.4740613);
  });

  test("surfaces search failures and invalid results instead of returning stale coordinates", async () => {
    await assert.rejects(
      searchNominatim("Unknown", new AbortController().signal, async () =>
        new Response("[]", { status: 200 })),
      /No matching place was found/,
    );
    await assert.rejects(
      searchNominatim("Hyderabad", new AbortController().signal, async () =>
        new Response(JSON.stringify([{ lat: "not-a-number", lon: "78", display_name: "Hyderabad" }]), { status: 200 })),
      /invalid coordinates/,
    );
    await assert.rejects(
      searchNominatim("Hyderabad", new AbortController().signal, async () =>
        new Response("unavailable", { status: 503 })),
      /HTTP 503/,
    );
  });
});

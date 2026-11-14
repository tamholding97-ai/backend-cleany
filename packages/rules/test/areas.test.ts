import assert from "node:assert/strict";
import { test } from "node:test";
import { readAppHome } from "../src/app-home";
import { boundsOf, inBoundary, readBoundary, readZones } from "../src/areas";
import { appValues } from "../src/values";

// A square around Al Sadd ([longitude, latitude])
const square = { type: "Polygon", coordinates: [[[51.48, 25.27], [51.51, 25.27], [51.51, 25.3], [51.48, 25.3], [51.48, 25.27]]] };

test("an area's outline: read from a geometry, a Feature or a collection; checked to be in Qatar", () => {
  assert.deepEqual(readBoundary(square), square);
  assert.deepEqual(readBoundary({ type: "Feature", properties: {}, geometry: square }), square);
  assert.deepEqual(readBoundary(JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", geometry: square }] })), square);
  assert.equal(readBoundary(null), null);
  assert.equal(readBoundary(""), null);
  assert.throws(() => readBoundary({ type: "Polygon", coordinates: [[[25.27, 51.48], [25.27, 51.51], [25.3, 51.51], [25.27, 51.48]]] }), /Qatar/);
  assert.throws(() => readBoundary("not json"), /GeoJSON/);
  assert.throws(() => readBoundary({ type: "Point", coordinates: [51.5, 25.28] }));
});

test("a pin in an area, its box and middle; zones tidied", () => {
  const b = readBoundary(square)!;
  assert.equal(inBoundary(b, 25.285, 51.495), true);
  assert.equal(inBoundary(b, 25.35, 51.53), false);
  const withHole = readBoundary({ ...square, coordinates: [...square.coordinates, [[51.49, 25.28], [51.5, 25.28], [51.5, 25.29], [51.49, 25.29], [51.49, 25.28]]] })!;
  assert.equal(inBoundary(withHole, 25.285, 51.495), false, "in the hole");
  assert.deepEqual(boundsOf(b).bounds, { south: 25.27, west: 51.48, north: 25.3, east: 51.51 });
  assert.deepEqual(readZones([39, "38", 38, 0, 120, 2.5]), [38, 39]);
});

test("the app's start-up: the pop-up's count and the lists of values", () => {
  assert.equal(readAppHome(null, ["a"]).nextAvailable.max, 4);
  assert.equal(readAppHome({ nextAvailable: { max: 6 } }, ["a"]).nextAvailable.max, 6);
  assert.equal(readAppHome({ nextAvailable: { max: 5 } }, ["a"]).nextAvailable.max, 4);
  const v = appValues();
  assert.deepEqual(v.families.map((f) => f.key), ["cleaning", "maintenance", "repair", "facility", "other"]);
  assert.deepEqual(v.windows.map((w) => w.key), ["morning", "afternoon", "evening"]);
  assert.ok(v.reviewTags.find((t) => t.key === "late")?.positive === false);
  assert.ok(v.paymentMethods.every((p) => p.en && p.ar));
});

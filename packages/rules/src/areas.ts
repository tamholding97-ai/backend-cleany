// The service areas' outlines (the app's map and "which area is this pin in"): each area may have a boundary, a GeoJSON
// Polygon or MultiPolygon in [longitude, latitude] (Cleany's team pastes it in the dashboard → Areas & hours), and the
// Qatar zone numbers it covers. Read and checked here; the lookup is a plain point-in-polygon.

export type Ring = Array<[number, number]>;
export type AreaBoundary = { type: "Polygon"; coordinates: Ring[] } | { type: "MultiPolygon"; coordinates: Ring[][] };

/** Qatar and around: a point outside is a mistake (latitude and longitude swapped, another country) */
const QATAR = { minLat: 24, maxLat: 27, minLng: 50, maxLng: 52.5 };

const isPoint = (p: unknown): p is [number, number] =>
  Array.isArray(p) && p.length >= 2 && typeof p[0] === "number" && typeof p[1] === "number" && p[0] >= QATAR.minLng && p[0] <= QATAR.maxLng && p[1] >= QATAR.minLat && p[1] <= QATAR.maxLat;
const isRing = (r: unknown): r is Ring => Array.isArray(r) && r.length >= 4 && r.length <= 5000 && r.every(isPoint);
const isPolygon = (p: unknown): p is Ring[] => Array.isArray(p) && p.length >= 1 && p.length <= 50 && p.every(isRing);

/**
 * A boundary from what was pasted: a geometry (Polygon or MultiPolygon), a Feature, or a FeatureCollection with one
 * feature; null for nothing. Throws (a message for the form) when it isn't one, or isn't in Qatar.
 */
export function readBoundary(input: unknown): AreaBoundary | null {
  if (input === null || input === undefined || input === "") return null;
  let v: any = input;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      throw new Error("The outline isn't GeoJSON");
    }
  }
  if (v?.type === "FeatureCollection") {
    if (!Array.isArray(v.features) || v.features.length !== 1) throw new Error("Paste one area's outline (one feature)");
    v = v.features[0];
  }
  if (v?.type === "Feature") v = v.geometry;
  if (v?.type === "Polygon" && isPolygon(v.coordinates)) return { type: "Polygon", coordinates: v.coordinates.map((r: Ring) => r.map((p) => [p[0], p[1]] as [number, number])) };
  if (v?.type === "MultiPolygon" && Array.isArray(v.coordinates) && v.coordinates.length >= 1 && v.coordinates.length <= 20 && v.coordinates.every(isPolygon))
    return { type: "MultiPolygon", coordinates: v.coordinates.map((poly: Ring[]) => poly.map((r) => r.map((p) => [p[0], p[1]] as [number, number]))) };
  throw new Error("The outline must be a Polygon or MultiPolygon in Qatar, in [longitude, latitude]");
}

/** Inside a ring (ray casting; on the edge counts as either) */
function inRing(ring: Ring, lng: number, lat: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The point is in the area: inside its outer ring and not in a hole */
export function inBoundary(b: AreaBoundary, lat: number, lng: number) {
  const polygons = b.type === "Polygon" ? [b.coordinates] : b.coordinates;
  return polygons.some(([outer, ...holes]) => inRing(outer, lng, lat) && !holes.some((h) => inRing(h, lng, lat)));
}

/** The outline's box and middle, for the map's first view */
export function boundsOf(b: AreaBoundary) {
  const points = (b.type === "Polygon" ? b.coordinates : b.coordinates.flat()).flat();
  const lats = points.map((p) => p[1]);
  const lngs = points.map((p) => p[0]);
  const bounds = { south: Math.min(...lats), west: Math.min(...lngs), north: Math.max(...lats), east: Math.max(...lngs) };
  return { bounds, center: { lat: (bounds.south + bounds.north) / 2, lng: (bounds.west + bounds.east) / 2 } };
}

/** Qatar's zone numbers (1–98), each once, in order */
export const readZones = (v: unknown): number[] =>
  Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 98))].sort((a, b) => a - b).slice(0, 60) : [];

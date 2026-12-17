// Intersection of GeoJSON geometries with boxes, and the relation of item bboxes to boxes.
// Boxes are [minx, miny, maxx, maxy]. Boxes with minx > maxx cross the antimeridian (RFC 7946, 5.2).

/**
 * Splits a box that crosses the antimeridian into two boxes.
 */
export function splitBox(b) {
  if (b[0] <= b[2]) {
    return [b];
  }
  return [[b[0], b[1], 180, b[3]], [-180, b[1], b[2], b[3]]];
}

function to2d(b) {
  return b.length === 6 ? [b[0], b[1], b[3], b[4]] : b;
}

export function crossesAntimeridian(bbox) {
  return Array.isArray(bbox) && to2d(bbox)[0] > to2d(bbox)[2];
}

/**
 * Relation of an item bbox to a query box: 'none' (they don't intersect),
 * 'within' (the item bbox is within the box, so its geometry intersects the box)
 * or 'partial' (the geometry must be checked).
 */
export function bboxRelation(itemBbox, query) {
  if (!itemBbox) {
    return 'partial';
  }
  const items = splitBox(to2d(itemBbox));
  const queries = splitBox(query);
  let overlaps = false;
  for (const a of items) {
    for (const q of queries) {
      if (a[0] <= q[2] && a[2] >= q[0] && a[1] <= q[3] && a[3] >= q[1]) {
        overlaps = true;
      }
    }
  }
  if (!overlaps) {
    return 'none';
  }
  const within = items.every(a => queries.some(q => a[0] >= q[0] && a[2] <= q[2] && a[1] >= q[1] && a[3] <= q[3]));
  return within ? 'within' : 'partial';
}

function pointInBox([x, y], b) {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
}

function segmentsIntersect(p1, p2, p3, p4) {
  const d = (a, b, c) => (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
  const onSegment = (a, b, c) => Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);
  const d1 = d(p3, p4, p1);
  const d2 = d(p3, p4, p2);
  const d3 = d(p1, p2, p3);
  const d4 = d(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return (d1 === 0 && onSegment(p3, p4, p1)) || (d2 === 0 && onSegment(p3, p4, p2))
    || (d3 === 0 && onSegment(p1, p2, p3)) || (d4 === 0 && onSegment(p1, p2, p4));
}

function segmentIntersectsBox(a, b, box) {
  if (pointInBox(a, box) || pointInBox(b, box)) {
    return true;
  }
  const corners = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]];
  for (let i = 0; i < 4; i++) {
    if (segmentsIntersect(a, b, corners[i], corners[(i + 1) % 4])) {
      return true;
    }
  }
  return false;
}

function lineIntersectsBox(coords, box) {
  if (coords.length === 1) {
    return pointInBox(coords[0], box);
  }
  for (let i = 1; i < coords.length; i++) {
    if (segmentIntersectsBox(coords[i - 1], coords[i], box)) {
      return true;
    }
  }
  return false;
}

function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function polygonIntersectsBox(rings, box) {
  if (rings.length === 0) {
    return false;
  }
  // An edge of the polygon touches the box
  if (rings.some(ring => lineIntersectsBox(ring, box))) {
    return true;
  }
  // The box is completely inside the polygon (and not in a hole)
  const center = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  return pointInRing(center, rings[0]) && !rings.slice(1).some(hole => pointInRing(center, hole));
}

function intersects(geometry, box) {
  switch (geometry?.type) {
    case 'Point':
      return pointInBox(geometry.coordinates, box);
    case 'MultiPoint':
      return geometry.coordinates.some(p => pointInBox(p, box));
    case 'LineString':
      return lineIntersectsBox(geometry.coordinates, box);
    case 'MultiLineString':
      return geometry.coordinates.some(line => lineIntersectsBox(line, box));
    case 'Polygon':
      return polygonIntersectsBox(geometry.coordinates, box);
    case 'MultiPolygon':
      return geometry.coordinates.some(polygon => polygonIntersectsBox(polygon, box));
    case 'GeometryCollection':
      return geometry.geometries.some(g => intersects(g, box));
    default:
      return false;
  }
}

/**
 * Whether a GeoJSON geometry intersects a box (planar, in longitude/latitude).
 */
export function geometryIntersectsBox(geometry, query) {
  return splitBox(query).some(box => intersects(geometry, box));
}

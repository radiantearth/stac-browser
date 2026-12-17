// WKB -> GeoJSON, for geometry columns that the reader returns as bytes (e.g. without GeoParquet metadata).
export function wkbToGeoJson(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;

  function readGeometry() {
    const le = view.getUint8(offset) === 1;
    offset += 1;
    let type = view.getUint32(offset, le);
    offset += 4;
    // EWKB flags
    let hasZ = Boolean(type & 0x80000000);
    let hasM = Boolean(type & 0x40000000);
    if (type & 0x20000000) {
      offset += 4; // SRID
    }
    type &= 0x0fffffff;
    // ISO WKB: 1000 = Z, 2000 = M, 3000 = ZM
    const iso = Math.floor(type / 1000);
    hasZ = hasZ || iso === 1 || iso === 3;
    hasM = hasM || iso === 2 || iso === 3;
    const dims = 2 + (hasZ ? 1 : 0) + (hasM ? 1 : 0);
    type %= 1000;

    const point = () => {
      const p = [];
      for (let i = 0; i < dims; i++) {
        p.push(view.getFloat64(offset, le));
        offset += 8;
      }
      return hasZ ? p.slice(0, 3) : p.slice(0, 2);
    };
    const count = () => {
      const n = view.getUint32(offset, le);
      offset += 4;
      return n;
    };
    const points = () => Array.from({ length: count() }, point);
    const rings = () => Array.from({ length: count() }, points);
    const parts = () => Array.from({ length: count() }, () => readGeometry().coordinates);

    switch (type) {
      case 1: return { type: 'Point', coordinates: point() };
      case 2: return { type: 'LineString', coordinates: points() };
      case 3: return { type: 'Polygon', coordinates: rings() };
      case 4: return { type: 'MultiPoint', coordinates: parts() };
      case 5: return { type: 'MultiLineString', coordinates: parts() };
      case 6: return { type: 'MultiPolygon', coordinates: parts() };
      case 7: return { type: 'GeometryCollection', geometries: Array.from({ length: count() }, readGeometry) };
      default: throw new Error(`Unsupported WKB geometry type ${type}`);
    }
  }

  return readGeometry();
}

// Incognito-Safe Storage + Real OpenStreetMap (lat, lon) Track URL Serializer

const STORAGE_KEY = 'home_turf_racer_osm_v2';

const DEFAULT_SAVE = {
  coins: 60,
  unlockedCars: ['tuner', 'hatch'],
  p1Car: 'tuner',
  p2Car: 'hatch',
  selectedPreset: 'bengaluru',
  muted: false,
  cityTrophies: {},
  bestTimes: {},
  p1Wins: 0,
  p2Wins: 0,
  customTrack: null // Saved real-world OpenStreetMap coordinates + custom home & obstacles!
};

const memFallback = {};

function safeGet(key) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch (_err) {}
  return Object.prototype.hasOwnProperty.call(memFallback, key) ? memFallback[key] : null;
}

function safeSet(key, val) {
  memFallback[key] = val;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, val);
    }
  } catch (_err) {}
}

export function loadSave() {
  const raw = safeGet(STORAGE_KEY);
  const base = JSON.parse(JSON.stringify(DEFAULT_SAVE));
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw);
    return {
      ...base,
      ...parsed,
      cityTrophies: { ...(parsed.cityTrophies || {}) },
      bestTimes: { ...(parsed.bestTimes || {}) },
      unlockedCars: Array.from(new Set([...base.unlockedCars, ...(parsed.unlockedCars || [])]))
    };
  } catch (_err) {
    return base;
  }
}

export function writeSave(save) {
  try {
    safeSet(STORAGE_KEY, JSON.stringify(save));
  } catch (_err) {}
}

// Compact URL-safe serializer preserving exact real-world OpenStreetMap (lat, lon) + track design!
const OB_CODE = { boost: 'b', ramp: 'r', oil: 'o', bumper: 'p', mud: 'm', coin: 'c', cone: 'k' };
const CODE_OB = { b: 'boost', r: 'ramp', o: 'oil', p: 'bumper', m: 'mud', c: 'coin', k: 'cone' };

export function encodeCustomTrack(track) {
  try {
    const compact = {
      n: String(track.cityName || 'My OSM Track').slice(0, 28),
      g: [
        Number((track.centerLat ?? 12.9784).toFixed(5)),
        Number((track.centerLon ?? 77.6408).toFixed(5))
      ],
      h: [Math.round(track.home.x), Math.round(track.home.y), Number((track.home.angle || 0).toFixed(2))],
      f: [Math.round(track.finish.x), Math.round(track.finish.y)],
      l: track.laps || 2,
      c: (track.checkpoints || []).slice(0, 12).map((cp) => [Math.round(cp.x), Math.round(cp.y)]),
      r: (track.customRoads || []).slice(0, 18).map((rd) => [
        Math.round(rd.x1),
        Math.round(rd.y1),
        Math.round(rd.x2),
        Math.round(rd.y2)
      ]),
      o: (track.obstacles || []).slice(0, 50).map((ob) => [
        OB_CODE[ob.kind] || 'b',
        Math.round(ob.x),
        Math.round(ob.y),
        Number((ob.angle || 0).toFixed(2))
      ])
    };
    const json = JSON.stringify(compact);
    const b64 = typeof btoa === 'function'
      ? btoa(encodeURIComponent(json))
      : Buffer.from(encodeURIComponent(json)).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch (_e) {
    return '';
  }
}

export function decodeCustomTrack(encoded) {
  if (!encoded) return null;
  try {
    let b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    const uri = typeof atob === 'function'
      ? atob(b64)
      : Buffer.from(b64, 'base64').toString('utf8');
    const c = JSON.parse(decodeURIComponent(uri));
    return {
      cityName: c.n || 'Shared OSM Track',
      centerLat: Array.isArray(c.g) ? Number(c.g[0]) : 12.9784,
      centerLon: Array.isArray(c.g) ? Number(c.g[1]) : 77.6408,
      home: { x: c.h[0], y: c.h[1], angle: c.h[2] || 0 },
      finish: { x: c.f[0], y: c.f[1] },
      laps: c.l || 2,
      checkpoints: (c.c || []).map(([x, y]) => ({ x, y })),
      customRoads: (c.r || []).map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, width: 76 })),
      obstacles: (c.o || []).map(([code, x, y, angle]) => ({
        kind: CODE_OB[code] || 'boost',
        x,
        y,
        angle: angle || 0
      }))
    };
  } catch (_e) {
    return null;
  }
}

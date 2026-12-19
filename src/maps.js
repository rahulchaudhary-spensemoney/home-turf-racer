// OpenStreetMap World Map Builder, Real-World Coordinate Presets & Vehicles Catalog
// Map Space: 3200 x 3200 (~900m x 900m real-world OpenStreetMap neighborhood!)

import {
  WORLD_SPAN,
  REAL_WORLD_PLACES,
  createProjection,
  buildAutoCircuitFromOsmGraph
} from './osm.js';

export const MAP_W = WORLD_SPAN;
export const MAP_H = WORLD_SPAN;

export const CARS = [
  { id: 'tuner',   name: 'Street GT',      color: '#38bdf8', stripe: '#ffffff', speed: 470, accel: 600, grip: 0.91, offroad: 0.74, cost: 0 },
  { id: 'hatch',   name: 'Turbo Hatch',    color: '#f43f5e', stripe: '#fde047', speed: 460, accel: 650, grip: 0.93, offroad: 0.78, cost: 0 },
  { id: 'taxi',    name: 'Drift Cab',      color: '#facc15', stripe: '#0f172a', speed: 485, accel: 630, grip: 0.87, offroad: 0.76, cost: 80 },
  { id: 'rally',   name: 'Rally 4x4',      color: '#22c55e', stripe: '#ffffff', speed: 480, accel: 640, grip: 0.92, offroad: 0.95, cost: 130 },
  { id: 'monster', name: 'Monster Truck',  color: '#fb923c', stripe: '#7c2d12', speed: 470, accel: 620, grip: 0.89, offroad: 1.0,  cost: 190 },
  { id: 'police',  name: 'Metro Cruiser',  color: '#1e293b', stripe: '#38bdf8', speed: 505, accel: 675, grip: 0.93, offroad: 0.80, cost: 250, siren: true },
  { id: 'formula', name: 'Apex F1',        color: '#ef4444', stripe: '#fef08a', speed: 535, accel: 720, grip: 0.96, offroad: 0.70, cost: 340 },
  { id: 'cyber',   name: 'Neon Blade',     color: '#a855f7', stripe: '#22d3ee', speed: 530, accel: 730, grip: 0.94, offroad: 0.84, adUnlock: true },
  { id: 'goldgt',  name: 'Royal Hypercar', color: '#fbbf24', stripe: '#ffffff', speed: 545, accel: 745, grip: 0.95, offroad: 0.86, adUnlock: true },
  { id: 'rocket',  name: 'Jet Buggy',      color: '#2dd4bf', stripe: '#f43f5e', speed: 555, accel: 770, grip: 0.92, offroad: 0.94, adUnlock: true }
];

export const OBSTACLE_TOOLS = [
  { id: 'home',       icon: '🏠', name: 'Set Home' },
  { id: 'checkpoint', icon: '🚩', name: 'Checkpoint' },
  { id: 'finish',     icon: '🏁', name: 'Finish Line' },
  { id: 'road',       icon: '🛣️', name: 'Draw Road' },
  { id: 'boost',      icon: '⚡', name: 'Nitro Pad' },
  { id: 'ramp',       icon: '🛫', name: 'Jump Ramp' },
  { id: 'bumper',     icon: '🚧', name: 'Tire Bumper' },
  { id: 'oil',        icon: '🛢️', name: 'Oil Slick' },
  { id: 'mud',        icon: '🌀', name: 'Mud Pit' },
  { id: 'coin',       icon: '🪙', name: 'Gold Coin' },
  { id: 'cone',       icon: '🔺', name: 'Traffic Cone' },
  { id: 'erase',      icon: '🗑️', name: 'Eraser' }
];

export const CITY_PRESETS = REAL_WORLD_PLACES.map((pl) => ({
  id: pl.id,
  name: pl.name,
  lat: pl.lat,
  lon: pl.lon,
  laps: 2
}));

export const DEFAULT_THEME = {
  land: '#eae7df',
  block: '#f2efe9',
  park: '#c8facc',
  water: '#93c5fd',
  road: '#334155',
  curb: '#ffffff',
  line: '#fde047',
  roofA: 'rgba(248, 113, 113, 0.52)',
  roofB: 'rgba(96, 165, 250, 0.48)',
  wall: 'rgba(100, 116, 139, 0.5)'
};

// Build a live Real-World OpenStreetMap Track from Overpass geometry + real Slippy Tile Projection!
export function buildRealOsmMap(placeInfo, osmGeometry = null, customOverrides = null) {
  const centerLat = Number(customOverrides?.centerLat ?? placeInfo.lat ?? 12.9784);
  const centerLon = Number(customOverrides?.centerLon ?? placeInfo.lon ?? 77.6408);
  const cityName = customOverrides?.cityName || placeInfo.name || 'OpenStreetMap Area';
  const proj = createProjection(centerLat, centerLon);

  if (osmGeometry && osmGeometry.roads && osmGeometry.roads.length >= 3) {
    const autoCircuit = buildAutoCircuitFromOsmGraph(
      osmGeometry,
      customOverrides?.home?.x ?? MAP_W * 0.5,
      customOverrides?.home?.y ?? MAP_H * 0.5
    );

    return {
      isRealOsm: true,
      hasOverpassVectors: true,
      cityName,
      centerLat,
      centerLon,
      proj,
      osmGraph: { nodes: osmGeometry.nodes, adj: osmGeometry.adj },
      theme: DEFAULT_THEME,
      laps: customOverrides?.laps || 2,
      roads: osmGeometry.roads,
      customRoads: customOverrides?.customRoads ? [...customOverrides.customRoads] : [],
      waters: [],
      parks: [],
      buildings: osmGeometry.buildings.map((b, i) => ({
        ...b,
        roof: i % 2 === 0 ? DEFAULT_THEME.roofA : DEFAULT_THEME.roofB
      })),
      home: customOverrides?.home ? { ...customOverrides.home } : autoCircuit.home,
      finish: customOverrides?.finish ? { ...customOverrides.finish } : autoCircuit.finish,
      checkpoints:
        customOverrides?.checkpoints && customOverrides.checkpoints.length > 0
          ? customOverrides.checkpoints.map((c) => ({ ...c }))
          : autoCircuit.checkpoints,
      obstacles:
        customOverrides?.obstacles && customOverrides.obstacles.length > 0
          ? customOverrides.obstacles.map((o) => ({ ...o, taken: false }))
          : autoCircuit.obstacles
    };
  }

  // Instant starter / offline fallback on the exact same real-world (centerLat, centerLon) projection!
  // Real OpenStreetMap tiles STILL render underneath while Overpass vector roads load or if offline!
  const fallback = generateFallbackGridOnProjection(cityName, centerLat, centerLon, proj, customOverrides);
  return fallback;
}

export function generateCityMap(queryOrPresetId = 'bengaluru', customOverrides = null) {
  const preset =
    CITY_PRESETS.find((p) => p.id === queryOrPresetId) ||
    CITY_PRESETS[0];
  const lat = customOverrides?.centerLat ?? preset.lat;
  const lon = customOverrides?.centerLon ?? preset.lon;
  const name = customOverrides?.cityName || (
    CITY_PRESETS.some((p) => p.id === queryOrPresetId) ? preset.name : String(queryOrPresetId)
  );
  return buildRealOsmMap({ name, lat, lon }, null, customOverrides);
}

function generateFallbackGridOnProjection(cityName, centerLat, centerLon, proj, customOverrides) {
  const cols = [680, 1280, 1920, 2520];
  const rows = [680, 1280, 1920, 2520];
  const roads = [];

  rows.forEach((y, i) => {
    roads.push({ x1: cols[0], y1: y, x2: cols[3], y2: y, width: 84, name: i === 1 ? 'MAIN AVE' : '' });
  });
  cols.forEach((x, i) => {
    roads.push({ x1: x, y1: rows[0], x2: x, y2: rows[3], width: 84, name: i === 1 ? 'CENTRAL RD' : '' });
  });
  roads.push({ x1: cols[0], y1: rows[1], x2: cols[1], y2: rows[0], width: 78, name: '' });
  roads.push({ x1: cols[2], y1: rows[3], x2: cols[3], y2: rows[2], width: 78, name: '' });

  const defaultHome = { x: cols[1], y: rows[2], angle: 0 };
  const defaultCps = [
    { x: cols[2], y: rows[2] },
    { x: cols[2], y: rows[1] },
    { x: cols[1], y: rows[1] }
  ];
  const defaultFinish = { x: cols[1], y: rows[2] + 120 };
  const defaultObs = [
    { kind: 'boost', x: (cols[1] + cols[2]) * 0.5, y: rows[2], angle: 0, taken: false },
    { kind: 'ramp',  x: cols[2], y: (rows[1] + rows[2]) * 0.5, angle: -Math.PI * 0.5, taken: false },
    { kind: 'boost', x: (cols[1] + cols[2]) * 0.5, y: rows[1], angle: Math.PI, taken: false }
  ];

  return {
    isRealOsm: true,
    hasOverpassVectors: false,
    cityName,
    centerLat,
    centerLon,
    proj,
    osmGraph: null,
    theme: DEFAULT_THEME,
    laps: customOverrides?.laps || 2,
    roads,
    customRoads: customOverrides?.customRoads ? [...customOverrides.customRoads] : [],
    waters: [],
    parks: [],
    buildings: [],
    home: customOverrides?.home ? { ...customOverrides.home } : defaultHome,
    finish: customOverrides?.finish ? { ...customOverrides.finish } : defaultFinish,
    checkpoints: customOverrides?.checkpoints
      ? customOverrides.checkpoints.map((c) => ({ ...c }))
      : defaultCps,
    obstacles: customOverrides?.obstacles
      ? customOverrides.obstacles.map((o) => ({ ...o, taken: false }))
      : defaultObs
  };
}

export function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function isPointOnAnyRoad(px, py, roads, extraMargin = 0) {
  for (const r of roads) {
    const halfW = (r.width || 72) * 0.5 + extraMargin;
    if (distToSegment(px, py, r.x1, r.y1, r.x2, r.y2) <= halfW) {
      return true;
    }
  }
  return false;
}

export function getCarSpec(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}

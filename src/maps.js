// Open Street-Map Generator, 8 World City Presets & 10 Unlockable Vehicles
// Map Space: 2800 x 2000 (100% offline/CSP-compliant GPS vector map engine!)

export const MAP_W = 2800;
export const MAP_H = 2000;

export const CARS = [
  { id: 'tuner',   name: 'Street GT',      color: '#38bdf8', stripe: '#ffffff', speed: 510, accel: 620, grip: 0.9,  offroad: 0.72, cost: 0 },
  { id: 'hatch',   name: 'Turbo Hatch',    color: '#f43f5e', stripe: '#fde047', speed: 495, accel: 670, grip: 0.93, offroad: 0.76, cost: 0 },
  { id: 'taxi',    name: 'Drift Cab',      color: '#facc15', stripe: '#0f172a', speed: 525, accel: 650, grip: 0.86, offroad: 0.75, cost: 80 },
  { id: 'rally',   name: 'Rally 4x4',      color: '#22c55e', stripe: '#ffffff', speed: 520, accel: 660, grip: 0.92, offroad: 0.94, cost: 130 },
  { id: 'monster', name: 'Monster Truck',  color: '#fb923c', stripe: '#7c2d12', speed: 505, accel: 640, grip: 0.89, offroad: 1.0,  cost: 190 },
  { id: 'police',  name: 'Metro Cruiser',  color: '#1e293b', stripe: '#38bdf8', speed: 545, accel: 690, grip: 0.92, offroad: 0.78, cost: 250, siren: true },
  { id: 'formula', name: 'Apex F1',        color: '#ef4444', stripe: '#fef08a', speed: 575, accel: 740, grip: 0.96, offroad: 0.68, cost: 340 },
  { id: 'cyber',   name: 'Neon Blade',     color: '#a855f7', stripe: '#22d3ee', speed: 570, accel: 750, grip: 0.94, offroad: 0.82, adUnlock: true },
  { id: 'goldgt',  name: 'Royal Hypercar', color: '#fbbf24', stripe: '#ffffff', speed: 585, accel: 760, grip: 0.95, offroad: 0.84, adUnlock: true },
  { id: 'rocket',  name: 'Jet Buggy',      color: '#2dd4bf', stripe: '#f43f5e', speed: 590, accel: 790, grip: 0.91, offroad: 0.92, adUnlock: true }
];

export const OBSTACLE_TOOLS = [
  { id: 'home',       icon: '🏠', name: 'Set Home Start' },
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

export const CITY_PRESETS = [
  { id: 'hometown', name: 'Hometown Suburbs',   query: 'Hometown Suburbs',   theme: 'day',    laps: 2 },
  { id: 'mumbai',   name: 'Mumbai Marine Drive', query: 'Mumbai Marine Drive', theme: 'sunset', laps: 2 },
  { id: 'tokyo',    name: 'Tokyo Shibuya Drift', query: 'Tokyo Shibuya',      theme: 'night',  laps: 2 },
  { id: 'nyc',      name: 'NYC Manhattan Grid',  query: 'New York Midtown',   theme: 'day',    laps: 2 },
  { id: 'paris',    name: 'Paris Champs Circle', query: 'Paris Etoile',       theme: 'day',    laps: 2 },
  { id: 'monaco',   name: 'Monaco Harbor GP',    query: 'Monaco Harbor',      theme: 'coastal',laps: 2 },
  { id: 'sf',       name: 'San Francisco Hills', query: 'San Francisco',      theme: 'sunset', laps: 2 },
  { id: 'dubai',    name: 'Dubai Palm Circuit',  query: 'Dubai Oasis',        theme: 'desert', laps: 2 }
];

export const THEMES = {
  day:     { land: '#e8efd8', block: '#f5f5f0', park: '#bbf7d0', water: '#7dd3fc', road: '#334155', curb: '#cbd5e1', line: '#fef08a', roofA: '#fca5a5', roofB: '#93c5fd', wall: '#cbd5e1' },
  sunset:  { land: '#fde68a', block: '#fef3c7', park: '#86efac', water: '#38bdf8', road: '#334155', curb: '#f8fafc', line: '#fde047', roofA: '#fb923c', roofB: '#f472b6', wall: '#d6d3d1' },
  night:   { land: '#1e293b', block: '#0f172a', park: '#14532d', water: '#0369a1', road: '#334155', curb: '#64748b', line: '#22d3ee', roofA: '#818cf8', roofB: '#f472b6', wall: '#1e1b4b' },
  coastal: { land: '#ecfccb', block: '#f8fafc', park: '#86efac', water: '#0ea5e9', road: '#334155', curb: '#e2e8f0', line: '#ffffff', roofA: '#fb7185', roofB: '#fdba74', wall: '#e2e8f0' },
  desert:  { land: '#fef08a', block: '#fef9c3', park: '#a7f3d0', water: '#38bdf8', road: '#3f3f46', curb: '#f5f5f4', line: '#facc15', roofA: '#fcd34d', roofB: '#fda4af', wall: '#e7e5e4' }
};

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || 'Home').toLowerCase().trim();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seedStr) {
  let s = hashSeed(seedStr) || 123456789;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export function generateCityMap(queryOrPreset = 'Hometown Suburbs', customOverrides = null) {
  const preset = CITY_PRESETS.find((p) => p.id === queryOrPreset || p.query.toLowerCase() === String(queryOrPreset).toLowerCase());
  const cityName = customOverrides?.cityName || (preset ? preset.name : String(queryOrPreset || 'My Home Neighborhood').trim());
  const rng = makeRng(cityName);

  const themeKeys = ['day', 'coastal', 'sunset', 'night', 'desert'];
  const themeName = preset ? preset.theme : themeKeys[Math.floor(rng() * themeKeys.length)];
  const theme = THEMES[themeName] || THEMES.day;

  // 1. Build realistic Urban Street Grid + Diagonal Boulevards + Outer Ring Road
  const cols = [380, 960, 1520, 2080, 2440].map((x, i) =>
    i === 0 || i === 4 ? x : Math.round(x + (rng() - 0.5) * 140)
  );
  const rows = [340, 780, 1240, 1660].map((y, i) =>
    i === 0 || i === 3 ? y : Math.round(y + (rng() - 0.5) * 110)
  );

  const streetSuffixes = ['MAIN ST', 'PARK AVE', 'HARBOR DR', 'OAK BLVD', 'METRO WAY', 'CROWN RD', 'SUNSET LN'];
  const cleanTitle = cityName.toUpperCase().slice(0, 14);
  const roads = [];

  // Horizontal avenues
  rows.forEach((y, idx) => {
    roads.push({
      x1: cols[0],
      y1: y,
      x2: cols[cols.length - 1],
      y2: y,
      width: idx === 1 ? 124 : 108,
      name: idx === 1 ? `${cleanTitle} BLVD` : streetSuffixes[idx % streetSuffixes.length]
    });
  });

  // Vertical streets
  cols.forEach((x, idx) => {
    roads.push({
      x1: x,
      y1: rows[0],
      x2: x,
      y2: rows[rows.length - 1],
      width: idx === 2 ? 120 : 106,
      name: streetSuffixes[(idx + 3) % streetSuffixes.length]
    });
  });

  // Scenic Diagonal Shortcut Boulevard!
  const diagIdx = rng() > 0.5 ? 0 : 1;
  if (diagIdx === 0) {
    roads.push({ x1: cols[0], y1: rows[1], x2: cols[2], y2: rows[0], width: 108, name: 'EXPRESSWAY' });
    roads.push({ x1: cols[2], y1: rows[3], x2: cols[4], y2: rows[2], width: 108, name: 'COASTAL CUT' });
  } else {
    roads.push({ x1: cols[1], y1: rows[0], x2: cols[3], y2: rows[2], width: 108, name: 'SKYLINE DR' });
  }

  // Append any player-drawn custom roads!
  const customRoads = customOverrides?.customRoads ? [...customOverrides.customRoads] : [];

  // 2. Water River / Harbor Coastline & Parks
  const waters = [];
  if (themeName === 'coastal' || preset?.id === 'mumbai' || preset?.id === 'monaco') {
    waters.push({ x: 0, y: 1760, w: MAP_W, h: 260 });
  } else {
    waters.push({ x: cols[2] + 95, y: 0, w: 150, h: MAP_H, isRiver: true });
  }

  const parks = [
    { x: cols[0] + 85, y: rows[0] + 85, w: cols[1] - cols[0] - 170, h: rows[1] - rows[0] - 170 },
    { x: cols[2] + 85, y: rows[1] + 85, w: cols[3] - cols[2] - 170, h: rows[2] - rows[1] - 170 }
  ];

  // 3. 3D Buildings & Neighborhood Houses tucked cleanly inside non-park blocks
  const buildings = [];
  for (let ci = 0; ci < cols.length - 1; ci++) {
    for (let ri = 0; ri < rows.length - 1; ri++) {
      // Skip park blocks
      if ((ci === 0 && ri === 0) || (ci === 2 && ri === 1)) continue;
      const bx0 = cols[ci] + 92;
      const by0 = rows[ri] + 92;
      const bw = cols[ci + 1] - cols[ci] - 184;
      const bh = rows[ri + 1] - rows[ri] - 184;
      if (bw < 90 || bh < 80) continue;

      const subCols = bw > 260 ? 2 : 1;
      for (let sc = 0; sc < subCols; sc++) {
        const w = (bw - (subCols - 1) * 24) / subCols;
        const x = bx0 + sc * (w + 24);
        const y = by0;
        // Skip if diagonal road passes close to building center
        const cx = x + w * 0.5;
        const cy = y + bh * 0.5;
        if (isPointOnAnyRoad(cx, cy, roads, 95)) continue;

        buildings.push({
          x,
          y,
          w,
          h: bh,
          height3d: 16 + Math.floor(rng() * 20),
          roof: rng() > 0.5 ? theme.roofA : theme.roofB
        });
      }
    }
  }

  // 4. Default Home Pin, Checkpoints, Finish Line & Fun Starter Obstacles!
  const defaultHome = { x: cols[0], y: rows[2], angle: 0 };
  const defaultCheckpoints = [
    { x: cols[2], y: rows[2] },
    { x: cols[4], y: rows[1] },
    { x: cols[2], y: rows[0] },
    { x: cols[0], y: rows[1] }
  ];
  const defaultFinish = { x: cols[0], y: rows[2] - 135 };

  const defaultObstacles = [
    { kind: 'boost',  x: (cols[0] + cols[1]) * 0.5, y: rows[2], angle: 0 },
    { kind: 'ramp',   x: (cols[1] + cols[2]) * 0.5, y: rows[2], angle: 0 },
    { kind: 'oil',    x: cols[2] + 15, y: (rows[1] + rows[2]) * 0.5, angle: 0 },
    { kind: 'boost',  x: (cols[2] + cols[3]) * 0.5, y: rows[1], angle: 0 },
    { kind: 'bumper', x: cols[4], y: (rows[0] + rows[1]) * 0.5, angle: 0 },
    { kind: 'ramp',   x: (cols[3] + cols[2]) * 0.5, y: rows[0], angle: Math.PI },
    { kind: 'coin',   x: (cols[1] + cols[2]) * 0.5, y: rows[0], angle: 0 },
    { kind: 'coin',   x: (cols[1] + cols[2]) * 0.5 - 60, y: rows[0], angle: 0 },
    { kind: 'mud',    x: cols[0], y: (rows[0] + rows[1]) * 0.5, angle: 0 }
  ];

  return {
    cityName,
    themeName,
    theme,
    laps: customOverrides?.laps || (preset ? preset.laps : 2),
    roads,
    customRoads,
    waters,
    parks,
    buildings,
    home: customOverrides?.home ? { ...customOverrides.home } : defaultHome,
    finish: customOverrides?.finish ? { ...customOverrides.finish } : defaultFinish,
    checkpoints: customOverrides?.checkpoints
      ? customOverrides.checkpoints.map((c) => ({ ...c }))
      : defaultCheckpoints,
    obstacles: customOverrides?.obstacles
      ? customOverrides.obstacles.map((o) => ({ ...o, taken: false }))
      : defaultObstacles.map((o) => ({ ...o, taken: false }))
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
    const halfW = (r.width || 108) * 0.5 + extraMargin;
    if (distToSegment(px, py, r.x1, r.y1, r.x2, r.y2) <= halfW) {
      return true;
    }
  }
  return false;
}

export function getCarSpec(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}

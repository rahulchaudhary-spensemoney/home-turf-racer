// Home Turf Racer — Real OpenStreetMap Controller, Live Nominatim/GPS Search,
// Overpass Street Extractor, Smart Road-Snapping Obstacle Designer & 1P/2P Split-Screen!

import { loadSave, writeSave, encodeCustomTrack, decodeCustomTrack } from './storage.js';
import { poki } from './poki.js';
import { sound } from './audio.js';
import {
  searchOpenStreetMapPlaces,
  fetchRealOsmGeometry,
  buildAutoCircuitFromOsmGraph,
  snapPointToNearestRoad
} from './osm.js';
import {
  MAP_W,
  MAP_H,
  CARS,
  CITY_PRESETS,
  OBSTACLE_TOOLS,
  buildRealOsmMap,
  generateCityMap
} from './maps.js';
import { createRacer, stepRaceSimulation, triggerCarEmote } from './physics.js';
import { renderStreetRacer } from './renderer.js';

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

const save = loadSave();
sound.setUserMuted(save.muted);

let isTouchDevice =
  'ontouchstart' in window ||
  (navigator.maxTouchPoints && navigator.maxTouchPoints > 0);

// Top-level state (Zero TDZ!)
const keysDown = new Set();
const justPressed = new Set();

const touchCtrl = {
  1: { left: false, right: false, gas: false, nitro: false },
  2: { left: false, right: false, gas: false, nitro: false }
};

const mouseDrive = { active: false, clientX: 0, clientY: 0 };

const editorState = {
  tool: 'pan', // 'pan' | 'home' | 'checkpoint' | 'finish' | 'road' | 'boost' | 'ramp' | ...
  placeAngle: 0,
  autoAlignAngle: true,
  camX: MAP_W * 0.5,
  camY: MAP_H * 0.5,
  zoom: 0.52,
  panning: false,
  panMoved: false,
  panStartX: 0,
  panStartY: 0,
  camStartX: 0,
  camStartY: 0,
  roadStart: null,
  cursorWorldX: MAP_W * 0.5,
  cursorWorldY: MAP_H * 0.5,
  cursorInside: false
};

let lastFrame = performance.now();
let accumulator = 0;
const FIXED_DT = 1 / 60;
let activeOverpassReqId = 0;

const app = {
  twoPlayer: false,
  presetId: save.selectedPreset || 'bengaluru',
  usingCustomMap: false,
  loadingOsm: false,
  searchResults: [],
  lastOsmGeometry: null,
  modal: null,              // null | 'finish' | 'cities' | 'garage'
  garageTarget: 1,
  raceCoinsEarned: 0,
  lastPrize: 0,
  doubleClaimed: false,
  toastTimer: 0,
  state: null
};

const simCallbacks = {
  onCountdownTick: (go) => sound.countdownBeep(go),
  onNitro: () => sound.nitroBoost(),
  onBoostPad: () => sound.nitroBoost(),
  onRampJump: () => sound.rampJump(),
  onLand: () => sound.landThud(),
  onBumper: () => sound.bumperHit(),
  onOil: () => sound.oilSlip(),
  onCoin: () => {
    sound.coin();
    app.raceCoinsEarned += 5;
    save.coins += 5;
    writeSave(save);
    syncHUD();
  },
  onCheckpoint: (car) => {
    sound.checkpoint();
    showToast(`🚩 ${car.name} CHECKPOINT ${car.nextCp}/${app.state.map.checkpoints.length}!`);
  },
  onLap: (car) => {
    sound.checkpoint();
    showToast(`🏁 ${car.name} FINAL LAP!`);
  },
  onRacerFinish: (car, place) => {
    if (car.isBot) return;
    const humans = app.state.racers.filter((r) => !r.isBot);
    const allDone = humans.every((h) => h.finished);
    if (allDone || !app.twoPlayer) {
      app.state.allHumansFinished = true;
      poki.gameplayStop();
      sound.winFanfare();

      const bestHuman = [...humans].sort((a, b) => a.rank - b.rank)[0];
      const rank = bestHuman.rank || place;
      const prize = rank === 1 ? 45 : rank === 2 ? 25 : 15;
      app.lastWinner = bestHuman;
      app.lastRank = rank;
      app.lastPrize = prize + app.raceCoinsEarned;
      app.doubleClaimed = false;
      save.coins += prize;

      if (rank === 1 && !app.usingCustomMap) {
        save.cityTrophies[app.presetId] = true;
      }
      if (app.twoPlayer && humans.length === 2) {
        if (humans[0].rank < humans[1].rank) save.p1Wins = (save.p1Wins || 0) + 1;
        else save.p2Wins = (save.p2Wins || 0) + 1;
      }
      writeSave(save);
      app.modal = 'finish';
      syncHUD();
      renderModal();
    }
  }
};

injectStyles();
const ui = buildOverlayDOM();
setupInputListeners();
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// Boot immediately on Frame 1 & stream live OpenStreetMap Overpass streets asynchronously!
(function boot() {
  const sharedTrackCode = poki.getURLParam('track');
  const decoded = sharedTrackCode ? decodeCustomTrack(sharedTrackCode) : null;

  if (decoded) {
    save.customTrack = decoded;
    app.usingCustomMap = true;
    loadRealLocation(
      { name: decoded.cityName, lat: decoded.centerLat, lon: decoded.centerLon },
      decoded,
      false,
      false
    );
    showToast(`🌍 LOADED REAL OSM TRACK: ${decoded.cityName.toUpperCase()}!`);
  } else if (save.customTrack && save.customTrack.centerLat) {
    app.usingCustomMap = true;
    loadRealLocation(
      { name: save.customTrack.cityName, lat: save.customTrack.centerLat, lon: save.customTrack.centerLon },
      save.customTrack,
      false,
      false
    );
  } else {
    const preset = CITY_PRESETS.find((p) => p.id === app.presetId) || CITY_PRESETS[0];
    loadRealLocation(preset, null, false, false);
  }

  requestAnimationFrame(loop);

  poki.init().then(() => {
    poki.gameLoadingFinished();
    if (!app.modal && app.state && app.state.mode !== 'editor') {
      poki.gameplayStart();
    }
  });
})();

// ============================================================================
// REAL OPENSTREETMAP LOCATION LOADER (TILES + OVERPASS VECTOR STREETS)
// ============================================================================

async function loadRealLocation(place, customOverrides = null, openInEditor = false, fireStart = true) {
  const reqId = ++activeOverpassReqId;
  app.lastOsmGeometry = null;

  // 1. Render immediately on real OpenStreetMap slippy tiles at (lat, lon) with 0ms wait!
  const instantMap = buildRealOsmMap(place, null, customOverrides);
  if (openInEditor) {
    app.state = {
      mode: 'editor',
      twoPlayer: app.twoPlayer,
      map: instantMap,
      racers: [createRacer({ id: 1, name: 'P1', carId: save.p1Car, x: instantMap.home.x, y: instantMap.home.y })],
      particles: [],
      skids: [],
      finishOrder: [],
      allHumansFinished: false,
      countdown: 0,
      raceTimer: 0,
      shake: 0,
      time: 0
    };
    enterMapEditor();
  } else {
    startRaceOnMap(instantMap, fireStart);
  }

  // 2. Fetch real OpenStreetMap Overpass vector streets & buildings in background!
  if (typeof fetch !== 'function') return;
  app.loadingOsm = true;
  syncHUD();
  showToast(`📡 LOADING REAL OPENSTREETMAP STREETS FOR ${place.name.toUpperCase()}...`);

  try {
    const osmGeom = await fetchRealOsmGeometry(place.lat, place.lon);
    if (reqId !== activeOverpassReqId) return;
    app.loadingOsm = false;

    if (osmGeom && osmGeom.roads.length >= 3) {
      app.lastOsmGeometry = osmGeom;
      const upgradedMap = buildRealOsmMap(place, osmGeom, customOverrides);
      const wasEditor = app.state && app.state.mode === 'editor';

      if (wasEditor) {
        app.state.map = upgradedMap;
        editorState.camX = upgradedMap.home.x;
        editorState.camY = upgradedMap.home.y;
        persistCustomMapFromState();
      } else if (app.state && app.state.raceTimer < 2.2) {
        // Seamlessly upgrade starting grid onto real OSM street before race gets underway!
        startRaceOnMap(upgradedMap, !app.modal);
      } else if (app.state) {
        app.state.map.roads = upgradedMap.roads;
        app.state.map.buildings = upgradedMap.buildings;
        app.state.map.osmGraph = upgradedMap.osmGraph;
        app.state.map.hasOverpassVectors = true;
      }
      showToast(`✅ ${osmGeom.roads.length} REAL OPENSTREETMAP STREETS LOADED!`);
    } else {
      showToast('🗺️ REAL OSM TILES ACTIVE — DRAW CUSTOM ROADS & OBSTACLES!');
    }
  } catch (_err) {
    if (reqId === activeOverpassReqId) app.loadingOsm = false;
  }
  syncHUD();
}

// ============================================================================
// RACE & OPENSTREETMAP DESIGNER INITIALIZATION
// ============================================================================

function startRaceOnMap(mapObj, fireGameplayStart = true) {
  app.modal = null;
  app.raceCoinsEarned = 0;

  for (const ob of mapObj.obstacles) {
    ob.taken = false;
    ob.vx = 0;
    ob.vy = 0;
  }

  const firstTarget = mapObj.checkpoints[0] || mapObj.finish;
  const startAngle = Math.atan2(firstTarget.y - mapObj.home.y, firstTarget.x - mapObj.home.x);
  mapObj.home.angle = startAngle;

  const perpX = -Math.sin(startAngle);
  const perpY = Math.cos(startAngle);
  const backX = -Math.cos(startAngle);
  const backY = -Math.sin(startAngle);

  const slot = (row, side) => ({
    x: mapObj.home.x + backX * row * 42 + perpX * side * 19,
    y: mapObj.home.y + backY * row * 42 + perpY * side * 19
  });

  const s1 = slot(0, -1);
  const s2 = slot(0, 1);
  const s3 = slot(1, -1);
  const s4 = slot(1, 1);

  const racers = [
    createRacer({ id: 1, name: 'P1', carId: save.p1Car, x: s1.x, y: s1.y, angle: startAngle })
  ];

  if (app.twoPlayer) {
    racers.push(
      createRacer({ id: 2, name: 'P2', carId: save.p2Car, x: s2.x, y: s2.y, angle: startAngle })
    );
  } else {
    racers.push(
      createRacer({ id: 2, name: 'RIVAL', isBot: true, botSkill: 0.99, carId: 'taxi', x: s2.x, y: s2.y, angle: startAngle })
    );
  }

  racers.push(
    createRacer({ id: 3, name: 'DRIFT', isBot: true, botSkill: 0.95, carId: 'rally', x: s3.x, y: s3.y, angle: startAngle }),
    createRacer({ id: 4, name: 'TURBO', isBot: true, botSkill: 0.92, carId: 'police', x: s4.x, y: s4.y, angle: startAngle })
  );

  app.state = {
    mode: 'race',
    twoPlayer: app.twoPlayer,
    map: mapObj,
    racers,
    particles: [],
    skids: [],
    finishOrder: [],
    allHumansFinished: false,
    countdown: 2.6,
    raceTimer: 0,
    shake: 0,
    time: 0
  };

  ui.editorBar.classList.add('hidden');
  renderModal();
  syncTouchVisibility();
  syncHUD();
  if (fireGameplayStart) poki.gameplayStart();
}

function enterMapEditor() {
  poki.gameplayStop();
  app.modal = null;
  if (!app.state) {
    app.state = { mode: 'editor', map: generateCityMap(app.presetId), racers: [], particles: [], skids: [], time: 0 };
  }
  app.state.mode = 'editor';

  editorState.camX = app.state.map.home.x;
  editorState.camY = app.state.map.home.y;
  editorState.zoom = 0.68;
  editorState.roadStart = null;
  if (editorState.tool === 'pan') setActiveEditorTool('boost');

  ui.cityInput.value = '';
  ui.searchResultsBox.classList.add('hidden');
  ui.editorBar.classList.remove('hidden');
  renderModal();
  syncTouchVisibility();
  syncHUD();
}

function setActiveEditorTool(toolId) {
  editorState.tool = toolId;
  editorState.roadStart = null;
  document.querySelectorAll('.ht-tool').forEach((el) => {
    el.classList.toggle('active', el.getAttribute('data-tool') === toolId);
  });
}

function persistCustomMapFromState() {
  if (!app.state) return;
  const m = app.state.map;
  save.customTrack = {
    cityName: m.cityName,
    centerLat: m.centerLat,
    centerLon: m.centerLon,
    laps: m.laps,
    home: { ...m.home },
    finish: { ...m.finish },
    checkpoints: m.checkpoints.map((c) => ({ ...c })),
    customRoads: (m.customRoads || []).map((r) => ({ ...r })),
    obstacles: m.obstacles.map((o) => ({ kind: o.kind, x: o.x, y: o.y, angle: o.angle || 0 }))
  };
  app.usingCustomMap = true;
  writeSave(save);
}

// ============================================================================
// MAIN LOOP
// ============================================================================

function loop(now) {
  const frameDt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;

  if (app.toastTimer > 0) {
    app.toastTimer -= frameDt;
    if (app.toastTimer <= 0) ui.toast.classList.remove('visible');
  }

  const paused = Boolean(app.modal) || poki.isAdPlaying;

  if (!paused && app.state) {
    if (app.state.mode === 'editor') {
      app.state.time += frameDt;
      if (document.activeElement !== ui.cityInput) {
        const panSpd = (680 / editorState.zoom) * frameDt;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) editorState.camX -= panSpd;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) editorState.camX += panSpd;
        if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) editorState.camY -= panSpd;
        if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) editorState.camY += panSpd;
        editorState.camX = Math.max(160, Math.min(MAP_W - 160, editorState.camX));
        editorState.camY = Math.max(160, Math.min(MAP_H - 160, editorState.camY));
      }
    } else {
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        const inputs = buildDrivingInputs();
        stepRaceSimulation(app.state, inputs, FIXED_DT, simCallbacks);
        justPressed.clear();
        accumulator -= FIXED_DT;
      }
    }
  }

  if (app.state) {
    renderStreetRacer(ctx, canvas.width, canvas.height, app.state, editorState);
  }

  requestAnimationFrame(loop);
}

// ============================================================================
// DRIVING & REAL OPENSTREETMAP EDITOR INPUTS
// ============================================================================

function screenToEditorWorld(clientX, clientY) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cx = clientX * dpr;
  const cy = clientY * dpr;
  const wx = (cx - canvas.width * 0.5) / editorState.zoom + editorState.camX;
  const wy = (cy - canvas.height * 0.5) / editorState.zoom + editorState.camY;
  return {
    x: Math.max(80, Math.min(MAP_W - 80, wx)),
    y: Math.max(80, Math.min(MAP_H - 80, wy))
  };
}

function setupInputListeners() {
  const GAME_KEYS = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Enter'
  ]);

  window.addEventListener(
    'keydown',
    (e) => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      sound.unlock();
      if (!keysDown.has(e.code)) {
        keysDown.add(e.code);
        justPressed.add(e.code);
      }
      mouseDrive.active = false;
    },
    { passive: false }
  );

  window.addEventListener('keyup', (e) => {
    keysDown.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keysDown.clear();
    mouseDrive.active = false;
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!app.state || app.state.mode !== 'editor') return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      editorState.zoom = Math.max(0.28, Math.min(1.6, editorState.zoom * factor));
    },
    { passive: false }
  );

  canvas.addEventListener('pointerdown', (e) => {
    sound.unlock();
    if (app.modal || poki.isAdPlaying) return;

    if (app.state && app.state.mode === 'editor') {
      ui.searchResultsBox.classList.add('hidden');
      const pt = screenToEditorWorld(e.clientX, e.clientY);
      editorState.cursorWorldX = pt.x;
      editorState.cursorWorldY = pt.y;
      editorState.cursorInside = true;

      // Drag with right/middle button OR with 'pan' tool OR drag > 10px with any tool to pan OpenStreetMap!
      editorState.panning = true;
      editorState.panMoved = false;
      editorState.panStartX = e.clientX;
      editorState.panStartY = e.clientY;
      editorState.camStartX = editorState.camX;
      editorState.camStartY = editorState.camY;
      editorState.isRightClick = e.button === 2 || e.button === 1;
      return;
    }

    if (e.pointerType === 'touch') {
      if (!isTouchDevice) {
        isTouchDevice = true;
        syncTouchVisibility();
      }
      return;
    }

    if (!app.twoPlayer) {
      mouseDrive.active = true;
      mouseDrive.clientX = e.clientX;
      mouseDrive.clientY = e.clientY;
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (app.state && app.state.mode === 'editor') {
      const pt = screenToEditorWorld(e.clientX, e.clientY);
      editorState.cursorWorldX = pt.x;
      editorState.cursorWorldY = pt.y;
      editorState.cursorInside = true;

      if (editorState.panning) {
        const distPx = Math.hypot(e.clientX - editorState.panStartX, e.clientY - editorState.panStartY);
        if (distPx > 8 || editorState.tool === 'pan' || editorState.isRightClick) {
          editorState.panMoved = true;
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          editorState.camX = Math.max(
            160,
            Math.min(MAP_W - 160, editorState.camStartX - ((e.clientX - editorState.panStartX) * dpr) / editorState.zoom)
          );
          editorState.camY = Math.max(
            160,
            Math.min(MAP_H - 160, editorState.camStartY - ((e.clientY - editorState.panStartY) * dpr) / editorState.zoom)
          );
        }
      }
      return;
    }
    if (mouseDrive.active) {
      mouseDrive.clientX = e.clientX;
      mouseDrive.clientY = e.clientY;
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (app.state && app.state.mode === 'editor' && editorState.panning) {
      const wasClick = !editorState.panMoved && !editorState.isRightClick && editorState.tool !== 'pan';
      editorState.panning = false;
      if (wasClick) {
        const pt = screenToEditorWorld(e.clientX, e.clientY);
        handleEditorClick(pt.x, pt.y);
      }
      return;
    }
    editorState.panning = false;
    mouseDrive.active = false;
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}

function handleEditorClick(wx, wy) {
  const map = app.state.map;
  const tool = editorState.tool;
  const allRoads = [...map.roads, ...(map.customRoads || [])];
  const nearestRoad = snapPointToNearestRoad(wx, wy, allRoads);

  if (tool === 'home') {
    // If clicked near a real OSM street, snap cleanly onto street center; otherwise exact spot!
    const useSnap = nearestRoad.dist < 65;
    map.home.x = Math.round(useSnap ? nearestRoad.x : wx);
    map.home.y = Math.round(useSnap ? nearestRoad.y : wy);
    if (useSnap) map.home.angle = nearestRoad.angle;
    if (app.state.racers[0]) {
      app.state.racers[0].x = map.home.x;
      app.state.racers[0].y = map.home.y;
    }
    sound.placeObject();
    const ll = map.proj ? map.proj.worldToLatLon(map.home.x, map.home.y) : null;
    showToast(
      ll
        ? `🏠 HOME PINNED AT ${ll.lat.toFixed(5)}°, ${ll.lon.toFixed(5)}°!`
        : '🏠 HOME START SET!'
    );
  } else if (tool === 'finish') {
    const useSnap = nearestRoad.dist < 65;
    map.finish.x = Math.round(useSnap ? nearestRoad.x : wx);
    map.finish.y = Math.round(useSnap ? nearestRoad.y : wy);
    sound.placeObject();
    showToast('🏁 FINISH ARCH PLACED ON MAP!');
  } else if (tool === 'checkpoint') {
    if (map.checkpoints.length >= 12) map.checkpoints.shift();
    const useSnap = nearestRoad.dist < 70;
    map.checkpoints.push({
      x: Math.round(useSnap ? nearestRoad.x : wx),
      y: Math.round(useSnap ? nearestRoad.y : wy)
    });
    sound.placeObject();
    showToast(`🚩 CHECKPOINT #${map.checkpoints.length} PLACED!`);
  } else if (tool === 'road') {
    if (!editorState.roadStart) {
      editorState.roadStart = { x: wx, y: wy };
      sound.uiClick();
      showToast('🛣️ TAP END POINT TO PAVE CUSTOM ROAD!');
    } else {
      map.customRoads = map.customRoads || [];
      map.customRoads.push({
        x1: Math.round(editorState.roadStart.x),
        y1: Math.round(editorState.roadStart.y),
        x2: Math.round(wx),
        y2: Math.round(wy),
        width: 76
      });
      editorState.roadStart = null;
      sound.placeObject();
      showToast('🛣️ CUSTOM SHORTCUT ROAD PAVED!');
    }
  } else if (tool === 'erase') {
    let removed = false;
    for (let i = map.obstacles.length - 1; i >= 0; i--) {
      if (Math.hypot(map.obstacles[i].x - wx, map.obstacles[i].y - wy) < 55) {
        map.obstacles.splice(i, 1);
        removed = true;
        break;
      }
    }
    if (!removed) {
      for (let i = map.checkpoints.length - 1; i >= 0; i--) {
        if (Math.hypot(map.checkpoints[i].x - wx, map.checkpoints[i].y - wy) < 70) {
          map.checkpoints.splice(i, 1);
          removed = true;
          break;
        }
      }
    }
    if (!removed && map.customRoads && map.customRoads.length > 0) {
      map.customRoads.pop();
      removed = true;
    }
    if (removed) sound.deleteObject();
  } else {
    // Auto-align Boost Pads & Jump Ramps along the real OpenStreetMap street angle!
    let angle = editorState.placeAngle;
    if (editorState.autoAlignAngle && nearestRoad.dist < 75 && (tool === 'boost' || tool === 'ramp')) {
      angle = nearestRoad.angle;
    }
    map.obstacles.push({
      kind: tool,
      x: Math.round(wx),
      y: Math.round(wy),
      angle,
      taken: false
    });
    sound.placeObject();
  }

  persistCustomMapFromState();
}

function buildDrivingInputs() {
  if (!app.twoPlayer) {
    let throttle =
      (keysDown.has('KeyW') || keysDown.has('ArrowUp') || touchCtrl[1].gas ? 1 : 0) -
      (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0);
    let steer =
      (keysDown.has('KeyD') || keysDown.has('ArrowRight') || touchCtrl[1].right ? 1 : 0) -
      (keysDown.has('KeyA') || keysDown.has('ArrowLeft') || touchCtrl[1].left ? 1 : 0);

    if (throttle === 0 && steer === 0 && mouseDrive.active && app.state) {
      const car = app.state.racers[0];
      const dx = mouseDrive.clientX - window.innerWidth * 0.5;
      const dy = mouseDrive.clientY - window.innerHeight * 0.5;
      if (Math.hypot(dx, dy) > 22) {
        const desired = Math.atan2(dy, dx);
        let diff = desired - car.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        throttle = 1;
        steer = Math.max(-1, Math.min(1, diff * 2.2));
      }
    }

    const nitro =
      keysDown.has('Space') ||
      keysDown.has('ShiftLeft') ||
      keysDown.has('ShiftRight') ||
      touchCtrl[1].nitro;

    return { 1: { throttle, steer, nitro } };
  }

  return {
    1: {
      throttle: (keysDown.has('KeyW') || touchCtrl[1].gas ? 1 : 0) - (keysDown.has('KeyS') ? 1 : 0),
      steer: (keysDown.has('KeyD') || touchCtrl[1].right ? 1 : 0) - (keysDown.has('KeyA') || touchCtrl[1].left ? 1 : 0),
      nitro: keysDown.has('Space') || keysDown.has('ShiftLeft') || touchCtrl[1].nitro
    },
    2: {
      throttle: (keysDown.has('ArrowUp') || touchCtrl[2].gas ? 1 : 0) - (keysDown.has('ArrowDown') ? 1 : 0),
      steer: (keysDown.has('ArrowRight') || touchCtrl[2].right ? 1 : 0) - (keysDown.has('ArrowLeft') || touchCtrl[2].left ? 1 : 0),
      nitro: keysDown.has('Enter') || keysDown.has('ShiftRight') || touchCtrl[2].nitro
    }
  };
}

function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
}

// ============================================================================
// POKI AD WRAPPERS
// ============================================================================

async function runCommercialTransition(afterFn) {
  await poki.commercialBreak(
    () => sound.setAdMuted(true),
    () => {
      sound.setAdMuted(false);
      afterFn();
    }
  );
}

async function runRewardedAction(onGranted) {
  const ok = await poki.rewardedBreak(
    () => sound.setAdMuted(true),
    () => sound.setAdMuted(false)
  );
  if (ok) {
    sound.winFanfare();
    onGranted();
    writeSave(save);
    syncHUD();
    renderModal();
  }
}

// ============================================================================
// OVERLAY UI, REAL OPENSTREETMAP SEARCH & GPS, DESIGNER DOCK & MODALS
// ============================================================================

function buildOverlayDOM() {
  const root = document.createElement('div');
  root.id = 'ht-ui';

  const allTools = [{ id: 'pan', icon: '🖐️', name: 'Pan Map' }, ...OBSTACLE_TOOLS];
  const toolsHTML = allTools
    .map(
      (t) => `
        <button class="ht-tool ${t.id === editorState.tool ? 'active' : ''}" data-tool="${t.id}" title="${t.name}">
          <span>${t.icon}</span><small>${t.name}</small>
        </button>
      `
    )
    .join('');

  root.innerHTML = `
    <div class="ht-topbar">
      <div class="ht-group">
        <button class="ht-pill" id="btn-cities">🌍 <span id="lbl-city">OPENSTREETMAP</span></button>
        <button class="ht-pill ht-edit-pill" id="btn-editor">🗺️ <span id="lbl-editor">SEARCH & DESIGN ON OSM</span></button>
        <button class="ht-pill" id="btn-2p">👥 <span id="lbl-2p">1P / 2P SPLIT</span></button>
      </div>
      <div class="ht-group">
        <button class="ht-pill ht-coin-pill" id="btn-garage">🪙 <span id="lbl-coins">0</span> • 🏎️ GARAGE</button>
        <button class="ht-pill ht-icon-pill" id="btn-restart" title="Restart Race">↻</button>
        <button class="ht-pill ht-icon-pill" id="btn-touch" title="Toggle Touch Controls">📱</button>
        <button class="ht-pill ht-icon-pill" id="btn-mute" title="Mute / Unmute">🔊</button>
      </div>
    </div>

    <!-- Real OpenStreetMap Search, GPS Locator & Obstacle Track Designer -->
    <div class="ht-editor-dock hidden" id="editor-bar">
      <div class="ht-search-wrap">
        <div class="ht-search-row">
          <input id="city-input" type="text" placeholder="Search real OpenStreetMap address, home street, city, or lat,lon..." />
          <button class="ht-mini-btn ht-green" id="btn-osm-search">🔍 Search OSM</button>
          <button class="ht-mini-btn ht-gps-btn" id="btn-my-gps" title="Jump to my real GPS street">📍 My GPS</button>
          <button class="ht-mini-btn" id="btn-auto-route" title="Auto-place circuit on real OSM intersections">✨ Auto-Route</button>
          <button class="ht-mini-btn" id="btn-zoom-in">➕</button>
          <button class="ht-mini-btn" id="btn-zoom-out">➖</button>
          <button class="ht-mini-btn" id="btn-rot">🔄 Rotate</button>
          <button class="ht-mini-btn" id="btn-clear-cp">🧹 Clear</button>
          <button class="ht-mini-btn" id="btn-share-map">🔗 Share</button>
          <button class="ht-mini-btn ht-race-go" id="btn-race-now">🏁 RACE HERE ▶</button>
        </div>
        <div class="ht-results hidden" id="osm-results"></div>
      </div>
      <div class="ht-tools-strip">${toolsHTML}</div>
    </div>

    <div class="ht-emote-bar" id="emote-bar">
      <button class="ht-emote" data-em="🏎️">🏎️</button>
      <button class="ht-emote" data-em="💨">💨</button>
      <button class="ht-emote" data-em="😂">😂</button>
      <button class="ht-emote" data-em="👑">👑</button>
    </div>

    <div class="ht-touch-layer hidden" id="touch-layer"></div>
    <div class="ht-modal-bg hidden" id="modal-bg"></div>
    <div class="ht-toast" id="ht-toast"></div>
  `;
  document.body.appendChild(root);

  const refs = {
    btnCities: root.querySelector('#btn-cities'),
    lblCity: root.querySelector('#lbl-city'),
    btnEditor: root.querySelector('#btn-editor'),
    lblEditor: root.querySelector('#lbl-editor'),
    btn2P: root.querySelector('#btn-2p'),
    lbl2P: root.querySelector('#lbl-2p'),
    btnGarage: root.querySelector('#btn-garage'),
    lblCoins: root.querySelector('#lbl-coins'),
    btnRestart: root.querySelector('#btn-restart'),
    btnTouch: root.querySelector('#btn-touch'),
    btnMute: root.querySelector('#btn-mute'),
    editorBar: root.querySelector('#editor-bar'),
    cityInput: root.querySelector('#city-input'),
    btnOsmSearch: root.querySelector('#btn-osm-search'),
    btnMyGps: root.querySelector('#btn-my-gps'),
    btnAutoRoute: root.querySelector('#btn-auto-route'),
    btnZoomIn: root.querySelector('#btn-zoom-in'),
    btnZoomOut: root.querySelector('#btn-zoom-out'),
    btnRot: root.querySelector('#btn-rot'),
    btnClearCp: root.querySelector('#btn-clear-cp'),
    btnShareMap: root.querySelector('#btn-share-map'),
    btnRaceNow: root.querySelector('#btn-race-now'),
    searchResultsBox: root.querySelector('#osm-results'),
    touchLayer: root.querySelector('#touch-layer'),
    modalBg: root.querySelector('#modal-bg'),
    toast: root.querySelector('#ht-toast')
  };

  refs.btnCities.addEventListener('click', () => {
    sound.unlock();
    sound.uiClick();
    openModal('cities');
  });

  refs.btnEditor.addEventListener('click', () => {
    sound.unlock();
    sound.uiClick();
    if (app.state && app.state.mode === 'editor') {
      persistCustomMapFromState();
      startRaceOnMap(app.state.map, true);
    } else {
      enterMapEditor();
    }
  });

  refs.btn2P.addEventListener('click', () => {
    sound.unlock();
    sound.uiClick();
    app.twoPlayer = !app.twoPlayer;
    rebuildTouchControls(refs.touchLayer);
    if (app.state && app.state.mode !== 'editor') {
      startRaceOnMap(app.state.map, true);
    }
    showToast(app.twoPlayer ? '👥 2P SPLIT-SCREEN ENABLED!' : '👤 1P FULLSCREEN ENABLED!');
    syncHUD(refs);
  });

  refs.btnGarage.addEventListener('click', () => {
    sound.unlock();
    sound.uiClick();
    openModal('garage');
  });

  refs.btnRestart.addEventListener('click', () => {
    sound.unlock();
    sound.uiClick();
    if (app.state) startRaceOnMap(app.state.map, true);
  });

  refs.btnTouch.addEventListener('click', () => {
    sound.unlock();
    sound.uiClick();
    isTouchDevice = !isTouchDevice;
    syncTouchVisibility(refs);
  });

  refs.btnMute.addEventListener('click', () => {
    sound.unlock();
    save.muted = !save.muted;
    sound.setUserMuted(save.muted);
    writeSave(save);
    syncHUD(refs);
  });

  // Real OpenStreetMap Nominatim Geocoding Search + Raw "lat, lon" Support!
  const executeRealOsmSearch = async () => {
    const raw = refs.cityInput.value.trim();
    if (!raw) {
      showToast('🔍 TYPE ANY CITY, NEIGHBORHOOD, OR ADDRESS!');
      return;
    }

    // Check if user pasted direct "lat, lon" coordinates (e.g. "12.9716, 77.5946")
    const coordMatch = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lon = Number(coordMatch[2]);
      if (lat >= -85 && lat <= 85 && lon >= -180 && lon <= 180) {
        refs.searchResultsBox.classList.add('hidden');
        await loadRealLocation({ name: `GPS ${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon }, null, true, false);
        return;
      }
    }

    showToast(`🌍 SEARCHING OPENSTREETMAP FOR "${raw.toUpperCase()}"...`);
    try {
      const places = await searchOpenStreetMapPlaces(raw);
      if (!places || places.length === 0) {
        showToast('⚠️ NO EXACT MATCH — TRY CITY OR AREA NAME!');
        return;
      }
      if (places.length === 1) {
        refs.searchResultsBox.classList.add('hidden');
        await loadRealLocation(
          { name: places[0].shortName, lat: places[0].lat, lon: places[0].lon },
          null,
          true,
          false
        );
        return;
      }

      // Show selectable real OpenStreetMap results list!
      refs.searchResultsBox.innerHTML = places
        .map(
          (pl, idx) => `
            <button class="ht-res-item" data-ridx="${idx}">
              <b>📍 ${pl.shortName}</b>
              <span>${pl.displayName}</span>
            </button>
          `
        )
        .join('');
      refs.searchResultsBox.classList.remove('hidden');

      refs.searchResultsBox.querySelectorAll('.ht-res-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = places[Number(btn.getAttribute('data-ridx'))];
          refs.searchResultsBox.classList.add('hidden');
          refs.cityInput.value = picked.shortName;
          loadRealLocation(
            { name: picked.shortName, lat: picked.lat, lon: picked.lon },
            null,
            true,
            false
          );
        });
      });
    } catch (_err) {
      showToast('⚠️ NETWORK BUSY — PICK A WORLD PRESET OR PASTE LAT,LON!');
    }
  };

  refs.btnOsmSearch.addEventListener('click', executeRealOsmSearch);
  refs.cityInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      refs.cityInput.blur();
      executeRealOsmSearch();
    }
  });

  // One-Tap Browser GPS Locator ("Jump straight to my real home street!")
  refs.btnMyGps.addEventListener('click', () => {
    sound.uiClick();
    if (!navigator.geolocation) {
      showToast('⚠️ GPS NOT SUPPORTED IN THIS BROWSER — TYPE YOUR STREET!');
      return;
    }
    showToast('📍 REQUESTING YOUR REAL GPS COORDINATES...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        loadRealLocation(
          { name: 'My Real Home Street', lat, lon },
          null,
          true,
          false
        );
      },
      () => {
        showToast('⚠️ GPS PERMISSION DECLINED — SEARCH YOUR STREET ABOVE!');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  // Auto-Route real OpenStreetMap streets around current Home Pin!
  refs.btnAutoRoute.addEventListener('click', () => {
    sound.placeObject();
    if (!app.state) return;
    if (app.lastOsmGeometry) {
      const circuit = buildAutoCircuitFromOsmGraph(
        app.lastOsmGeometry,
        app.state.map.home.x,
        app.state.map.home.y
      );
      app.state.map.home = circuit.home;
      app.state.map.checkpoints = circuit.checkpoints;
      app.state.map.finish = circuit.finish;
      app.state.map.obstacles = circuit.obstacles;
      persistCustomMapFromState();
      showToast('✨ AUTO-BUILT STREET CIRCUIT AROUND YOUR HOME!');
    } else {
      showToast('✨ TAP 🚩 CHECKPOINT ON ANY STREET CORNERS!');
    }
  });

  refs.btnZoomIn.addEventListener('click', () => {
    sound.uiClick();
    editorState.zoom = Math.min(1.6, editorState.zoom * 1.22);
  });

  refs.btnZoomOut.addEventListener('click', () => {
    sound.uiClick();
    editorState.zoom = Math.max(0.28, editorState.zoom / 1.22);
  });

  refs.btnRot.addEventListener('click', () => {
    sound.uiClick();
    editorState.autoAlignAngle = false;
    editorState.placeAngle = (editorState.placeAngle + Math.PI * 0.25) % (Math.PI * 2);
    showToast(`🔄 MANUAL TOOL ANGLE: ${Math.round((editorState.placeAngle * 180) / Math.PI)}°`);
  });

  refs.btnClearCp.addEventListener('click', () => {
    sound.deleteObject();
    if (app.state) {
      app.state.map.checkpoints = [];
      app.state.map.obstacles = [];
      app.state.map.customRoads = [];
      persistCustomMapFromState();
      showToast('🧹 CLEARED ROUTE & OBSTACLES — BUILD YOUR OWN!');
    }
  });

  refs.btnShareMap.addEventListener('click', async () => {
    sound.uiClick();
    persistCustomMapFromState();
    const code = encodeCustomTrack(save.customTrack);
    const url = await poki.shareableURL({ track: code });
    try {
      await navigator.clipboard.writeText(url);
      showToast('🔗 REAL OPENSTREETMAP TRACK LINK COPIED!');
    } catch (_e) {
      showToast('🔗 SHAREABLE TRACK READY!');
    }
  });

  refs.btnRaceNow.addEventListener('click', () => {
    sound.uiClick();
    persistCustomMapFromState();
    startRaceOnMap(app.state.map, true);
  });

  root.querySelectorAll('.ht-tool').forEach((b) => {
    b.addEventListener('click', () => {
      sound.uiClick();
      const tid = b.getAttribute('data-tool');
      if (tid === 'boost' || tid === 'ramp') editorState.autoAlignAngle = true;
      setActiveEditorTool(tid);
    });
  });

  root.querySelectorAll('.ht-emote').forEach((b) => {
    b.addEventListener('click', () => {
      sound.unlock();
      sound.horn();
      if (app.state && app.state.racers[0]) {
        triggerCarEmote(app.state.racers[0], b.getAttribute('data-em'));
      }
    });
  });

  rebuildTouchControls(refs.touchLayer);
  syncTouchVisibility(refs);
  return refs;
}

function rebuildTouchControls(container) {
  for (const id of [1, 2]) {
    touchCtrl[id] = { left: false, right: false, gas: false, nitro: false };
  }

  if (!app.twoPlayer) {
    container.innerHTML = `
      <div class="ht-tgroup ht-tleft">
        <button class="ht-tbtn" data-p="1" data-k="left">◀</button>
        <button class="ht-tbtn" data-p="1" data-k="right">▶</button>
      </div>
      <div class="ht-tgroup ht-tright">
        <button class="ht-tbtn ht-tnitro" data-p="1" data-k="nitro">🔥 NITRO</button>
        <button class="ht-tbtn ht-tgas" data-p="1" data-k="gas">GAS ▲</button>
      </div>
    `;
  } else {
    container.innerHTML = `
      <div class="ht-tgroup ht-tleft">
        <button class="ht-tbtn ht-tsm" data-p="1" data-k="left">◀</button>
        <button class="ht-tbtn ht-tsm" data-p="1" data-k="right">▶</button>
        <button class="ht-tbtn ht-tgas ht-tsm" data-p="1" data-k="gas">▲</button>
        <button class="ht-tbtn ht-tnitro ht-tsm" data-p="1" data-k="nitro">🔥</button>
      </div>
      <div class="ht-tgroup ht-tright">
        <button class="ht-tbtn ht-tnitro ht-tsm" data-p="2" data-k="nitro">🔥</button>
        <button class="ht-tbtn ht-tgas ht-tsm" data-p="2" data-k="gas">▲</button>
        <button class="ht-tbtn ht-tsm" data-p="2" data-k="left">◀</button>
        <button class="ht-tbtn ht-tsm" data-p="2" data-k="right">▶</button>
      </div>
    `;
  }

  container.querySelectorAll('.ht-tbtn').forEach((btn) => {
    const pid = Number(btn.getAttribute('data-p'));
    const k = btn.getAttribute('data-k');
    const down = (e) => {
      e.preventDefault();
      sound.unlock();
      touchCtrl[pid][k] = true;
      btn.classList.add('pressed');
    };
    const up = (e) => {
      e.preventDefault();
      touchCtrl[pid][k] = false;
      btn.classList.remove('pressed');
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  });
}

function syncTouchVisibility(refs = ui) {
  if (!refs) return;
  const inEditor = app.state && app.state.mode === 'editor';
  refs.touchLayer.classList.toggle('hidden', !isTouchDevice || Boolean(app.modal) || inEditor);
}

function syncHUD(refs = ui) {
  if (!refs) return;
  const mapName = app.state ? app.state.map.cityName : 'OpenStreetMap';
  refs.lblCity.textContent = (app.loadingOsm ? '📡 ' : '') + mapName.toUpperCase().slice(0, 18);
  const inEditor = app.state && app.state.mode === 'editor';
  refs.lblEditor.textContent = inEditor ? '🏁 START RACE' : 'SEARCH & DESIGN ON OSM';
  refs.btnEditor.classList.toggle('active-pill', inEditor);
  refs.lbl2P.textContent = app.twoPlayer ? '2P SPLIT ON' : '1P / 2P SPLIT';
  refs.btn2P.classList.toggle('active-pill', app.twoPlayer);
  refs.lblCoins.textContent = String(save.coins);
  refs.btnMute.textContent = save.muted ? '🔇' : '🔊';
}

function openModal(kind) {
  poki.gameplayStop();
  app.modal = kind;
  syncTouchVisibility();
  renderModal();
}

function closeModal() {
  app.modal = null;
  ui.modalBg.classList.add('hidden');
  syncTouchVisibility();
  if (app.state && app.state.mode !== 'editor') {
    poki.gameplayStart();
  }
}

function renderModal() {
  const bg = ui.modalBg;
  syncTouchVisibility();
  if (!app.modal) {
    bg.classList.add('hidden');
    bg.innerHTML = '';
    return;
  }
  bg.classList.remove('hidden');

  if (app.modal === 'finish') {
    const medals = ['🥇 1ST PLACE!', '🥈 2ND PLACE!', '🥉 3RD PLACE!', '🏁 FINISHED!'];
    const headline = app.twoPlayer
      ? `🏆 ${app.lastWinner.name} WINS (${medals[(app.lastRank || 1) - 1]})`
      : medals[(app.lastRank || 1) - 1];

    bg.innerHTML = `
      <div class="ht-card">
        <div style="font-size:48px">${app.lastRank === 1 ? '🏆' : '🏁'}</div>
        <h2>${headline}</h2>
        <p class="ht-stat">
          🌍 ${app.state.map.cityName} • ⏱️ <b>${app.state.raceTimer.toFixed(2)}s</b> • 🪙 <b>+${app.lastPrize}</b>
        </p>
        <div class="ht-btn-row">
          ${
            !app.doubleClaimed
              ? `<button class="ht-btn ht-btn-ad" id="m-dbl">🎬 2x COINS (+${app.lastPrize})</button>`
              : `<button class="ht-btn ht-btn-off" disabled>✅ 2x CLAIMED</button>`
          }
          <button class="ht-btn ht-btn-go" id="m-next">NEXT REAL CITY ▶</button>
        </div>
        <div class="ht-sub-row">
          <button class="ht-btn ht-btn-ghost" id="m-rematch">↻ REMATCH</button>
          <button class="ht-btn ht-btn-ghost" id="m-edit">🗺️ DESIGN ON OSM</button>
          <button class="ht-btn ht-btn-ghost" id="m-share">🔗 SHARE OSM TRACK</button>
        </div>
      </div>
    `;

    const dbl = bg.querySelector('#m-dbl');
    if (dbl) {
      dbl.addEventListener('click', () => {
        sound.uiClick();
        runRewardedAction(() => {
          app.doubleClaimed = true;
          save.coins += app.lastPrize;
          showToast(`🪙 +${app.lastPrize} BONUS COINS!`);
        });
      });
    }

    bg.querySelector('#m-next').addEventListener('click', () => {
      sound.uiClick();
      runCommercialTransition(() => {
        const curIdx = CITY_PRESETS.findIndex((p) => p.id === app.presetId);
        const nextPreset = CITY_PRESETS[(curIdx + 1) % CITY_PRESETS.length];
        app.presetId = nextPreset.id;
        save.selectedPreset = nextPreset.id;
        app.usingCustomMap = false;
        writeSave(save);
        loadRealLocation(nextPreset, null, false, true);
      });
    });

    bg.querySelector('#m-rematch').addEventListener('click', () => {
      sound.uiClick();
      runCommercialTransition(() => startRaceOnMap(app.state.map, true));
    });

    bg.querySelector('#m-edit').addEventListener('click', () => {
      sound.uiClick();
      enterMapEditor();
    });

    bg.querySelector('#m-share').addEventListener('click', async () => {
      sound.uiClick();
      persistCustomMapFromState();
      const code = encodeCustomTrack(save.customTrack);
      const url = await poki.shareableURL({ track: code });
      try {
        await navigator.clipboard.writeText(url);
        showToast('🔗 REAL OPENSTREETMAP TRACK LINK COPIED!');
      } catch (_e) {
        showToast('🔗 LINK READY!');
      }
    });
    return;
  }

  if (app.modal === 'cities') {
    const customBtn =
      save.customTrack && save.customTrack.centerLat
        ? `
          <button class="ht-city-card custom" id="m-load-custom">
            <b>🏠 My Saved OpenStreetMap Track: ${save.customTrack.cityName}</b>
            <span>📍 ${save.customTrack.centerLat.toFixed(4)}°, ${save.customTrack.centerLon.toFixed(4)}° • ${save.customTrack.obstacles.length} Obstacles</span>
          </button>
        `
        : '';

    const listHTML = CITY_PRESETS.map((p) => {
      const won = save.cityTrophies[p.id];
      return `
        <button class="ht-city-card ${p.id === app.presetId && !app.usingCustomMap ? 'active' : ''}" data-city="${p.id}">
          <b>${won ? '🏆' : '🌍'} ${p.name}</b>
          <span>📍 ${p.lat.toFixed(4)}°, ${p.lon.toFixed(4)}° (Real OpenStreetMap)</span>
        </button>
      `;
    }).join('');

    bg.innerHTML = `
      <div class="ht-card ht-card-wide">
        <div class="ht-hdr">
          <h2>🌍 OPENSTREETMAP WORLD EXPLORER</h2>
          <button class="ht-x" id="m-x">✕</button>
        </div>

        <div class="ht-modal-search">
          <input id="modal-osm-q" type="text" placeholder="Type ANY real street, home area, landmark, or city on Earth..." />
          <button class="ht-mini-btn ht-green" id="m-do-search">🔍 Search OSM</button>
          <button class="ht-mini-btn ht-gps-btn" id="m-do-gps">📍 My GPS</button>
        </div>
        <div id="modal-osm-results" class="ht-modal-res"></div>

        ${customBtn}
        <div class="ht-city-grid">${listHTML}</div>

        <p class="ht-privacy-note">
          Map data & geocoding © OpenStreetMap contributors (ODbL). Optional GPS stays locally in your browser and is never stored on external accounts.
        </p>
      </div>
    `;

    bg.querySelector('#m-x').addEventListener('click', () => {
      sound.uiClick();
      closeModal();
    });

    const qInput = bg.querySelector('#modal-osm-q');
    const resDiv = bg.querySelector('#modal-osm-results');

    const runModalSearch = async () => {
      const q = qInput.value.trim();
      if (!q) return;
      resDiv.innerHTML = `<div style="padding:8px;font-weight:800;color:#0284c7">📡 Searching real OpenStreetMap...</div>`;
      try {
        const places = await searchOpenStreetMapPlaces(q);
        if (!places.length) {
          resDiv.innerHTML = `<div style="padding:8px;color:#ef4444;font-weight:800">No match found — try adding city or country name!</div>`;
          return;
        }
        resDiv.innerHTML = places
          .map(
            (pl, i) => `
              <button class="ht-res-item" data-midx="${i}">
                <b>📍 ${pl.shortName} — Open in Track Designer ▶</b>
                <span>${pl.displayName}</span>
              </button>
            `
          )
          .join('');
        resDiv.querySelectorAll('[data-midx]').forEach((b) => {
          b.addEventListener('click', () => {
            const picked = places[Number(b.getAttribute('data-midx'))];
            sound.uiClick();
            loadRealLocation(
              { name: picked.shortName, lat: picked.lat, lon: picked.lon },
              null,
              true,
              false
            );
          });
        });
      } catch (_e) {
        resDiv.innerHTML = `<div style="padding:8px;color:#ef4444;font-weight:800">Search unavailable right now — pick a city below!</div>`;
      }
    };

    bg.querySelector('#m-do-search').addEventListener('click', runModalSearch);
    qInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runModalSearch();
      }
    });

    bg.querySelector('#m-do-gps').addEventListener('click', () => {
      sound.uiClick();
      if (!navigator.geolocation) {
        showToast('⚠️ GPS UNAVAILABLE — SEARCH YOUR ADDRESS ABOVE!');
        return;
      }
      showToast('📍 LOCATING YOUR REAL STREET...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          loadRealLocation(
            { name: 'My Real Home Street', lat: pos.coords.latitude, lon: pos.coords.longitude },
            null,
            true,
            false
          );
        },
        () => showToast('⚠️ GPS PERMISSION DECLINED — TYPE YOUR STREET ABOVE!')
      );
    });

    const loadCustom = bg.querySelector('#m-load-custom');
    if (loadCustom) {
      loadCustom.addEventListener('click', () => {
        sound.uiClick();
        app.usingCustomMap = true;
        loadRealLocation(
          { name: save.customTrack.cityName, lat: save.customTrack.centerLat, lon: save.customTrack.centerLon },
          save.customTrack,
          false,
          true
        );
      });
    }

    bg.querySelectorAll('[data-city]').forEach((b) => {
      b.addEventListener('click', () => {
        sound.uiClick();
        const cid = b.getAttribute('data-city');
        const preset = CITY_PRESETS.find((p) => p.id === cid) || CITY_PRESETS[0];
        app.presetId = cid;
        app.usingCustomMap = false;
        save.selectedPreset = cid;
        writeSave(save);
        runCommercialTransition(() => loadRealLocation(preset, null, false, true));
      });
    });
    return;
  }

  if (app.modal === 'garage') {
    const eqKey = app.garageTarget === 1 ? 'p1Car' : 'p2Car';
    const carsHTML = CARS.map((c) => {
      const owned = save.unlockedCars.includes(c.id);
      const eq = save[eqKey] === c.id;
      const cta = eq ? '✅ DRIVING' : owned ? 'SELECT' : c.adUnlock ? '🎬 FREE' : `🪙 ${c.cost}`;
      return `
        <button class="ht-car-item ${eq ? 'eq' : ''}" data-car="${c.id}">
          <span class="ht-swatch" style="background:${c.color};border-color:${c.stripe}"></span>
          <b>${c.name}</b>
          <small>SPD ${Math.round(c.speed / 5)} • OFFROAD ${Math.round(c.offroad * 100)}%</small>
          <span class="ht-cta">${cta}</span>
        </button>
      `;
    }).join('');

    bg.innerHTML = `
      <div class="ht-card ht-card-wide">
        <div class="ht-hdr">
          <h2>🏎️ STREET GARAGE • 🪙 ${save.coins}</h2>
          <button class="ht-x" id="m-x">✕</button>
        </div>
        <div class="ht-tabs-row">
          <div class="ht-tabs">
            <button class="ht-tab ${app.garageTarget === 1 ? 'active' : ''}" data-gp="1">Player 1 Car</button>
            <button class="ht-tab ${app.garageTarget === 2 ? 'active' : ''}" data-gp="2">Player 2 Car</button>
          </div>
          <button class="ht-tab ht-ad-pill" id="m-free-coins">🎬 +100 🪙</button>
        </div>
        <div class="ht-car-grid">${carsHTML}</div>
        <div class="ht-sub-row" style="margin-top:14px">
          <button class="ht-btn ht-btn-go" id="m-drive">DRIVE NOW ▶</button>
        </div>
      </div>
    `;

    bg.querySelector('#m-x').addEventListener('click', () => {
      sound.uiClick();
      closeModal();
    });
    bg.querySelector('#m-drive').addEventListener('click', () => {
      sound.uiClick();
      closeModal();
    });

    bg.querySelector('#m-free-coins').addEventListener('click', () => {
      sound.uiClick();
      runRewardedAction(() => {
        save.coins += 100;
        showToast('🪙 +100 FREE GARAGE COINS!');
      });
    });

    bg.querySelectorAll('[data-gp]').forEach((b) => {
      b.addEventListener('click', () => {
        sound.uiClick();
        app.garageTarget = Number(b.getAttribute('data-gp'));
        renderModal();
      });
    });

    bg.querySelectorAll('[data-car]').forEach((b) => {
      b.addEventListener('click', () => {
        const cid = b.getAttribute('data-car');
        const spec = CARS.find((x) => x.id === cid);
        if (!spec) return;

        if (save.unlockedCars.includes(cid)) {
          sound.uiClick();
          save[eqKey] = cid;
          writeSave(save);
          applyEquippedCars();
          renderModal();
          return;
        }
        if (spec.adUnlock) {
          sound.uiClick();
          runRewardedAction(() => {
            save.unlockedCars.push(cid);
            save[eqKey] = cid;
            applyEquippedCars();
            showToast(`🏎️ UNLOCKED ${spec.name.toUpperCase()}!`);
          });
          return;
        }
        if (save.coins >= spec.cost) {
          save.coins -= spec.cost;
          save.unlockedCars.push(cid);
          save[eqKey] = cid;
          sound.winFanfare();
          writeSave(save);
          applyEquippedCars();
          syncHUD();
          renderModal();
        } else {
          sound.deleteObject();
          showToast('🪙 NEED MORE COINS — RACE OR WATCH 🎬 +100!');
        }
      });
    });
  }
}

function applyEquippedCars() {
  if (!app.state) return;
  for (const r of app.state.racers) {
    if (r.id === 1) r.carId = save.p1Car;
    else if (r.id === 2 && !r.isBot) r.carId = save.p2Car;
  }
}

function showToast(msg) {
  app.toastTimer = 2.6;
  ui.toast.textContent = msg;
  ui.toast.classList.add('visible');
}

function injectStyles() {
  const s = document.createElement('style');
  s.textContent = `
    #ht-ui { position: fixed; inset: 0; pointer-events: none; z-index: 10; }
    .hidden { display: none !important; }
    .ht-topbar {
      display: flex; align-items: center; justify-content: space-between;
      padding: 10px 14px; gap: 8px; flex-wrap: wrap;
    }
    .ht-group { display: flex; align-items: center; gap: 7px; pointer-events: auto; flex-wrap: wrap; }
    .ht-pill {
      pointer-events: auto; border: 2.5px solid #0f172a; background: #ffffff;
      color: #0f172a; font-weight: 900; font-size: 13px; padding: 7px 13px;
      border-radius: 999px; cursor: pointer; box-shadow: 0 4px 0 rgba(15,23,42,0.4);
    }
    .ht-pill:active { transform: translateY(2px); }
    .ht-pill.active-pill { background: #fde047; }
    .ht-edit-pill { background: #38bdf8; color: #0f172a; }
    .ht-coin-pill { background: #fef08a; }
    .ht-icon-pill { padding: 7px 11px; font-size: 15px; }

    /* Real OpenStreetMap Designer Dock */
    .ht-editor-dock {
      position: fixed; bottom: 26px; left: 50%; transform: translateX(-50%);
      background: rgba(15, 23, 42, 0.92); border: 3px solid #38bdf8;
      border-radius: 22px; padding: 10px 14px; width: min(96vw, 1120px);
      pointer-events: auto; backdrop-filter: blur(6px);
    }
    .ht-search-wrap { position: relative; margin-bottom: 8px; }
    .ht-search-row {
      display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
    }
    #city-input, #modal-osm-q {
      flex: 1; min-width: 220px; border: 2px solid #38bdf8; border-radius: 10px;
      padding: 7px 11px; font-weight: 800; font-size: 13px; background: #ffffff;
      color: #0f172a; user-select: text; -webkit-user-select: text;
    }
    .ht-mini-btn {
      border: 2px solid #0f172a; border-radius: 10px; padding: 7px 10px;
      font-weight: 900; font-size: 12px; background: #e2e8f0; color: #0f172a; cursor: pointer;
    }
    .ht-green { background: #38bdf8; }
    .ht-gps-btn { background: #fde047; }
    .ht-race-go { background: #4ade80; font-size: 13px; padding: 7px 14px; }

    .ht-results {
      position: absolute; bottom: 100%; left: 0; right: 0; margin-bottom: 6px;
      background: #ffffff; border: 3px solid #0f172a; border-radius: 14px;
      max-height: 220px; overflow-y: auto; z-index: 30; box-shadow: 0 8px 24px rgba(0,0,0,0.35);
    }
    .ht-modal-search { display: flex; gap: 6px; margin-bottom: 8px; flex-wrap: wrap; }
    .ht-modal-res { margin-bottom: 10px; text-align: left; max-height: 170px; overflow-y: auto; }
    .ht-res-item {
      width: 100%; text-align: left; padding: 9px 12px; border: none;
      border-bottom: 1px solid #e2e8f0; background: #ffffff; cursor: pointer;
      display: flex; flex-direction: column; gap: 2px;
    }
    .ht-res-item:hover { background: #e0f2fe; }
    .ht-res-item b { font-size: 13px; color: #0f172a; }
    .ht-res-item span { font-size: 11px; color: #64748b; }

    .ht-tools-strip { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
    .ht-tool {
      border: 2px solid #334155; border-radius: 12px; background: #1e293b;
      color: #f8fafc; padding: 6px 8px; display: flex; flex-direction: column;
      align-items: center; min-width: 70px; cursor: pointer; font-size: 17px;
    }
    .ht-tool small { font-size: 10px; font-weight: 800; margin-top: 2px; white-space: nowrap; }
    .ht-tool.active { background: #fde047; color: #0f172a; border-color: #ffffff; }

    .ht-emote-bar {
      position: fixed; left: 14px; bottom: 28px; display: flex; gap: 6px; pointer-events: auto;
    }
    .ht-emote {
      width: 38px; height: 38px; border-radius: 50%; border: 2px solid #0f172a;
      background: rgba(255,255,255,0.9); font-size: 18px; cursor: pointer;
    }

    /* Touch Controls */
    .ht-touch-layer { position: fixed; inset: 0; pointer-events: none; }
    .ht-tgroup { position: fixed; bottom: 28px; display: flex; gap: 10px; align-items: flex-end; pointer-events: auto; }
    .ht-tleft { left: 18px; bottom: 68px; }
    .ht-tright { right: 18px; }
    .ht-tbtn {
      width: 72px; height: 72px; border-radius: 20px; border: 3px solid #0f172a;
      background: rgba(255,255,255,0.75); font-weight: 900; font-size: 22px; cursor: pointer;
    }
    .ht-tgas { width: 92px; height: 92px; border-radius: 50%; background: rgba(74,222,128,0.88); font-size: 16px; }
    .ht-tnitro { width: 78px; height: 64px; background: rgba(56,189,248,0.88); font-size: 13px; }
    .ht-tsm { width: 54px; height: 54px; font-size: 17px; }
    .ht-tbtn.pressed { transform: scale(0.92); background: #fde047; }

    /* Modals */
    .ht-modal-bg {
      position: fixed; inset: 0; background: rgba(15,23,42,0.72);
      backdrop-filter: blur(5px); display: flex; align-items: center; justify-content: center;
      padding: 16px; pointer-events: auto;
    }
    .ht-card {
      background: #ffffff; border: 4px solid #0f172a; border-radius: 26px;
      padding: 22px; max-width: 490px; width: 100%; text-align: center;
      box-shadow: 0 12px 0 rgba(15,23,42,0.45); max-height: 90vh; overflow-y: auto;
    }
    .ht-card-wide { max-width: 700px; }
    .ht-hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    .ht-card h2 { font-size: 20px; font-weight: 900; color: #0f172a; }
    .ht-x {
      width: 36px; height: 36px; border-radius: 50%; border: 2.5px solid #0f172a;
      background: #f1f5f9; font-weight: 900; cursor: pointer;
    }
    .ht-stat { color: #334155; font-size: 15px; margin: 8px 0 16px; }
    .ht-btn-row { display: flex; gap: 10px; flex-wrap: wrap; }
    .ht-sub-row { display: flex; gap: 8px; justify-content: center; margin-top: 10px; flex-wrap: wrap; }
    .ht-btn {
      border: 3px solid #0f172a; border-radius: 16px; padding: 13px 16px;
      font-weight: 900; font-size: 15px; cursor: pointer; box-shadow: 0 4px 0 #0f172a;
      flex: 1; min-width: 150px;
    }
    .ht-btn-go { background: #4ade80; color: #052e16; flex: 1.3; font-size: 16px; }
    .ht-btn-ad { background: #c084fc; color: #ffffff; flex: 1; }
    .ht-btn-off { background: #e2e8f0; color: #64748b; box-shadow: none; }
    .ht-btn-ghost { background: #f1f5f9; color: #0f172a; padding: 9px 13px; font-size: 13px; min-width: auto; }

    .ht-city-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(205px, 1fr)); gap: 9px; }
    .ht-city-card {
      border: 2.5px solid #0f172a; border-radius: 16px; padding: 11px 13px;
      background: #f8fafc; display: flex; flex-direction: column; align-items: flex-start;
      gap: 4px; cursor: pointer; box-shadow: 0 3px 0 #0f172a; text-align: left;
    }
    .ht-city-card.active { background: #fef08a; }
    .ht-city-card.custom { width: 100%; margin-bottom: 10px; background: #e0f2fe; border-color: #0284c7; }
    .ht-city-card span { font-size: 11.5px; color: #475569; font-weight: 700; }
    .ht-privacy-note { font-size: 11px; color: #64748b; margin-top: 12px; }

    .ht-tabs-row { display: flex; justify-content: space-between; margin-bottom: 12px; gap: 8px; flex-wrap: wrap; }
    .ht-tabs { display: flex; gap: 6px; }
    .ht-tab {
      border: 2px solid #0f172a; border-radius: 999px; background: #f1f5f9;
      padding: 6px 13px; font-weight: 800; font-size: 13px; cursor: pointer;
    }
    .ht-tab.active { background: #38bdf8; }
    .ht-ad-pill { background: #c084fc; color: #ffffff; }
    .ht-car-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(145px, 1fr)); gap: 9px; }
    .ht-car-item {
      border: 2.5px solid #0f172a; border-radius: 16px; padding: 10px 8px;
      background: #f8fafc; display: flex; flex-direction: column; align-items: center;
      gap: 4px; cursor: pointer; box-shadow: 0 3px 0 #0f172a;
    }
    .ht-car-item.eq { background: #dcfce7; }
    .ht-car-item small { font-size: 10px; color: #64748b; font-weight: 800; }
    .ht-swatch { width: 42px; height: 22px; border-radius: 7px; border: 3px solid #0f172a; }
    .ht-cta { font-size: 11px; font-weight: 900; background: #e2e8f0; padding: 3px 8px; border-radius: 999px; }

    .ht-toast {
      position: fixed; top: 64px; left: 50%; transform: translateX(-50%) translateY(-10px);
      background: #0f172a; color: #fef08a; padding: 8px 18px; border-radius: 999px;
      font-weight: 800; font-size: 13px; opacity: 0; transition: all 0.2s ease; pointer-events: none;
    }
    .ht-toast.visible { opacity: 1; transform: translateX(-50%) translateY(0); }
  `;
  document.head.appendChild(s);
}

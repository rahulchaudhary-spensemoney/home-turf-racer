// Home Turf Racer — Main Controller, Open-Map & Obstacle Designer, 1P/2P Split-Screen & Poki UI

import { loadSave, writeSave, encodeCustomTrack, decodeCustomTrack } from './storage.js';
import { poki } from './poki.js';
import { sound } from './audio.js';
import {
  MAP_W,
  MAP_H,
  CARS,
  CITY_PRESETS,
  OBSTACLE_TOOLS,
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
  tool: 'boost',
  placeAngle: 0,
  camX: MAP_W * 0.5,
  camY: MAP_H * 0.5,
  zoom: 0.44,
  panning: false,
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

const app = {
  twoPlayer: false,
  presetId: save.selectedPreset || 'hometown',
  usingCustomMap: false,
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

// Boot in 0ms!
(function boot() {
  const sharedTrackCode = poki.getURLParam('track');
  const decoded = sharedTrackCode ? decodeCustomTrack(sharedTrackCode) : null;

  if (decoded) {
    save.customTrack = decoded;
    app.usingCustomMap = true;
    startRaceOnMap(generateCityMap(decoded.cityName, decoded), false);
    showToast(`🏠 LOADED SHARED TRACK: ${decoded.cityName.toUpperCase()}!`);
  } else {
    const preset = CITY_PRESETS.find((p) => p.id === app.presetId) || CITY_PRESETS[0];
    startRaceOnMap(generateCityMap(preset.id), false);
  }

  requestAnimationFrame(loop);

  poki.init().then(() => {
    poki.gameLoadingFinished();
    if (!app.modal && app.state.mode !== 'editor') {
      poki.gameplayStart();
    }
  });
})();

// ============================================================================
// RACE & MAP EDITOR INITIALIZATION
// ============================================================================

function startRaceOnMap(mapObj, fireGameplayStart = true) {
  app.modal = null;
  app.raceCoinsEarned = 0;

  // Reset taken coins & knocked cones
  for (const ob of mapObj.obstacles) {
    ob.taken = false;
    ob.vx = 0;
    ob.vy = 0;
  }

  // Orient starting grid toward Checkpoint 1 or Finish!
  const firstTarget = mapObj.checkpoints[0] || mapObj.finish;
  const startAngle = Math.atan2(firstTarget.y - mapObj.home.y, firstTarget.x - mapObj.home.x);
  mapObj.home.angle = startAngle;

  const perpX = -Math.sin(startAngle);
  const perpY = Math.cos(startAngle);
  const backX = -Math.cos(startAngle);
  const backY = -Math.sin(startAngle);

  const slot = (row, side) => ({
    x: mapObj.home.x + backX * row * 48 + perpX * side * 24,
    y: mapObj.home.y + backY * row * 48 + perpY * side * 24
  });

  const s1 = slot(0, -1);
  const s2 = slot(0, 1);
  const s3 = slot(1, -1);
  const s4 = slot(1, 1);

  const racers = [
    createRacer({
      id: 1,
      name: 'P1',
      carId: save.p1Car,
      x: s1.x,
      y: s1.y,
      angle: startAngle
    })
  ];

  if (app.twoPlayer) {
    racers.push(
      createRacer({
        id: 2,
        name: 'P2',
        carId: save.p2Car,
        x: s2.x,
        y: s2.y,
        angle: startAngle
      })
    );
  } else {
    racers.push(
      createRacer({
        id: 2,
        name: 'RIVAL',
        isBot: true,
        botSkill: 0.99,
        carId: 'taxi',
        x: s2.x,
        y: s2.y,
        angle: startAngle
      })
    );
  }

  racers.push(
    createRacer({
      id: 3,
      name: 'DRIFT',
      isBot: true,
      botSkill: 0.95,
      carId: 'rally',
      x: s3.x,
      y: s3.y,
      angle: startAngle
    }),
    createRacer({
      id: 4,
      name: 'TURBO',
      isBot: true,
      botSkill: 0.92,
      carId: 'police',
      x: s4.x,
      y: s4.y,
      angle: startAngle
    })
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
  const currentMap = app.state ? app.state.map : generateCityMap(app.presetId);
  app.state.mode = 'editor';

  editorState.camX = MAP_W * 0.5;
  editorState.camY = MAP_H * 0.5;
  editorState.zoom = Math.min(
    (window.innerWidth - 40) / MAP_W,
    (window.innerHeight - 170) / MAP_H
  );
  editorState.roadStart = null;

  ui.cityInput.value = currentMap.cityName;
  ui.editorBar.classList.remove('hidden');
  renderModal();
  syncTouchVisibility();
  syncHUD();
  showToast('🗺️ TAP ANYWHERE TO SET 🏠 HOME, ROADS & OBSTACLES!');
}

function persistCustomMapFromState() {
  if (!app.state) return;
  const m = app.state.map;
  save.customTrack = {
    cityName: m.cityName,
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
      // Allow WASD/Arrow camera panning in editor when not typing in input box!
      if (document.activeElement !== ui.cityInput) {
        const panSpd = (650 / editorState.zoom) * frameDt;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) editorState.camX -= panSpd;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) editorState.camX += panSpd;
        if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) editorState.camY -= panSpd;
        if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) editorState.camY += panSpd;
        editorState.camX = Math.max(200, Math.min(MAP_W - 200, editorState.camX));
        editorState.camY = Math.max(200, Math.min(MAP_H - 200, editorState.camY));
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
// DRIVING & MAP EDITOR INPUTS
// ============================================================================

function screenToEditorWorld(clientX, clientY) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cx = clientX * dpr;
  const cy = clientY * dpr;
  const wx = (cx - canvas.width * 0.5) / editorState.zoom + editorState.camX;
  const wy = (cy - canvas.height * 0.5) / editorState.zoom + editorState.camY;
  return {
    x: Math.max(90, Math.min(MAP_W - 90, wx)),
    y: Math.max(90, Math.min(MAP_H - 90, wy))
  };
}

function setupInputListeners() {
  const GAME_KEYS = new Set([
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'Space',
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ShiftLeft',
    'ShiftRight',
    'Enter'
  ]);

  window.addEventListener(
    'keydown',
    (e) => {
      if (document.activeElement === ui.cityInput) return;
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

  // Editor Wheel Zoom
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!app.state || app.state.mode !== 'editor') return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.9;
      editorState.zoom = Math.max(0.28, Math.min(1.35, editorState.zoom * factor));
    },
    { passive: false }
  );

  canvas.addEventListener('pointerdown', (e) => {
    sound.unlock();
    if (app.modal || poki.isAdPlaying) return;

    if (app.state && app.state.mode === 'editor') {
      const pt = screenToEditorWorld(e.clientX, e.clientY);
      editorState.cursorWorldX = pt.x;
      editorState.cursorWorldY = pt.y;
      editorState.cursorInside = true;

      // Right-click or middle-click pans map!
      if (e.button === 2 || e.button === 1) {
        editorState.panning = true;
        editorState.panStartX = e.clientX;
        editorState.panStartY = e.clientY;
        editorState.camStartX = editorState.camX;
        editorState.camStartY = editorState.camY;
        return;
      }

      handleEditorClick(pt.x, pt.y);
      return;
    }

    if (e.pointerType === 'touch') {
      if (!isTouchDevice) {
        isTouchDevice = true;
        syncTouchVisibility();
      }
      return;
    }

    // 1P Mouse-Steer Drive on Canvas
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
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        editorState.camX =
          editorState.camStartX - ((e.clientX - editorState.panStartX) * dpr) / editorState.zoom;
        editorState.camY =
          editorState.camStartY - ((e.clientY - editorState.panStartY) * dpr) / editorState.zoom;
      }
      return;
    }
    if (mouseDrive.active) {
      mouseDrive.clientX = e.clientX;
      mouseDrive.clientY = e.clientY;
    }
  });

  window.addEventListener('pointerup', () => {
    editorState.panning = false;
    mouseDrive.active = false;
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}

function handleEditorClick(wx, wy) {
  const map = app.state.map;
  const tool = editorState.tool;

  if (tool === 'home') {
    map.home.x = wx;
    map.home.y = wy;
    sound.placeObject();
    showToast('🏠 HOME START MOVED HERE!');
  } else if (tool === 'finish') {
    map.finish.x = wx;
    map.finish.y = wy;
    sound.placeObject();
    showToast('🏁 FINISH LINE MOVED HERE!');
  } else if (tool === 'checkpoint') {
    if (map.checkpoints.length >= 10) map.checkpoints.shift();
    map.checkpoints.push({ x: wx, y: wy });
    sound.placeObject();
    showToast(`🚩 ADDED CHECKPOINT #${map.checkpoints.length}!`);
  } else if (tool === 'road') {
    if (!editorState.roadStart) {
      editorState.roadStart = { x: wx, y: wy };
      sound.uiClick();
      showToast('🛣️ TAP END POINT TO PAVE CUSTOM STREET!');
    } else {
      map.customRoads = map.customRoads || [];
      map.customRoads.push({
        x1: editorState.roadStart.x,
        y1: editorState.roadStart.y,
        x2: wx,
        y2: wy,
        width: 108
      });
      editorState.roadStart = null;
      sound.placeObject();
      showToast('🛣️ NEW STREET PAVED!');
    }
  } else if (tool === 'erase') {
    // Erase nearest obstacle, checkpoint, or custom road
    let removed = false;
    for (let i = map.obstacles.length - 1; i >= 0; i--) {
      if (Math.hypot(map.obstacles[i].x - wx, map.obstacles[i].y - wy) < 60) {
        map.obstacles.splice(i, 1);
        removed = true;
        break;
      }
    }
    if (!removed) {
      for (let i = map.checkpoints.length - 1; i >= 0; i--) {
        if (Math.hypot(map.checkpoints[i].x - wx, map.checkpoints[i].y - wy) < 75) {
          map.checkpoints.splice(i, 1);
          removed = true;
          break;
        }
      }
    }
    if (removed) sound.deleteObject();
  } else {
    map.obstacles.push({
      kind: tool,
      x: wx,
      y: wy,
      angle: editorState.placeAngle,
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

    // Mouse hold-to-drive toward cursor relative to screen center!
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

  // 2P Split-Screen Driving: P1 = WASD + Space | P2 = Arrows + Enter/ShiftRight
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
// OVERLAY UI, OPEN-MAP DESIGNER TOOLBAR, TOUCH CONTROLS & MODALS
// ============================================================================

function buildOverlayDOM() {
  const root = document.createElement('div');
  root.id = 'ht-ui';

  const toolsHTML = OBSTACLE_TOOLS.map(
    (t) => `
      <button class="ht-tool ${t.id === editorState.tool ? 'active' : ''}" data-tool="${t.id}" title="${t.name}">
        <span>${t.icon}</span><small>${t.name}</small>
      </button>
    `
  ).join('');

  root.innerHTML = `
    <div class="ht-topbar">
      <div class="ht-group">
        <button class="ht-pill" id="btn-cities">🌍 <span id="lbl-city">HOMETOWN</span></button>
        <button class="ht-pill ht-edit-pill" id="btn-editor">🗺️ <span id="lbl-editor">DESIGN MY HOME MAP</span></button>
        <button class="ht-pill" id="btn-2p">👥 <span id="lbl-2p">1P / 2P SPLIT</span></button>
      </div>
      <div class="ht-group">
        <button class="ht-pill ht-coin-pill" id="btn-garage">🪙 <span id="lbl-coins">0</span> • 🏎️ GARAGE</button>
        <button class="ht-pill ht-icon-pill" id="btn-restart" title="Restart Race">↻</button>
        <button class="ht-pill ht-icon-pill" id="btn-touch" title="Toggle Touch Controls">📱</button>
        <button class="ht-pill ht-icon-pill" id="btn-mute" title="Mute / Unmute">🔊</button>
      </div>
    </div>

    <!-- Interactive Open-Map & Home Obstacle Designer Dock -->
    <div class="ht-editor-dock hidden" id="editor-bar">
      <div class="ht-search-row">
        <span>🏠 My City / Home Street:</span>
        <input id="city-input" type="text" maxlength="24" placeholder="Type any city, area, or street..." />
        <button class="ht-mini-btn ht-green" id="btn-gen-map">🔍 Load Area</button>
        <button class="ht-mini-btn" id="btn-rot">🔄 Rotate (${Math.round((editorState.placeAngle * 180) / Math.PI)}°)</button>
        <button class="ht-mini-btn" id="btn-clear-cp">🚩 Reset Route</button>
        <button class="ht-mini-btn" id="btn-share-map">🔗 Share Map</button>
        <button class="ht-mini-btn ht-race-go" id="btn-race-now">🏁 RACE HERE ▶</button>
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
    btnGenMap: root.querySelector('#btn-gen-map'),
    btnRot: root.querySelector('#btn-rot'),
    btnClearCp: root.querySelector('#btn-clear-cp'),
    btnShareMap: root.querySelector('#btn-share-map'),
    btnRaceNow: root.querySelector('#btn-race-now'),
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
    if (app.state) {
      startRaceOnMap(app.state.map, true);
      showToast(app.twoPlayer ? '👥 2P SPLIT-SCREEN: WASD vs ARROWS!' : '👤 1P FULLSCREEN RACE!');
    }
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

  // Open-Map Neighborhood Search / Generation!
  const loadTypedArea = () => {
    const q = refs.cityInput.value.trim() || 'My Home Street';
    app.state.map = generateCityMap(q);
    persistCustomMapFromState();
    sound.placeObject();
    syncHUD(refs);
    showToast(`🗺️ GENERATED "${q.toUpperCase()}" STREET MAP!`);
  };

  refs.btnGenMap.addEventListener('click', loadTypedArea);
  refs.cityInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      refs.cityInput.blur();
      loadTypedArea();
    }
  });

  refs.btnRot.addEventListener('click', () => {
    sound.uiClick();
    editorState.placeAngle = (editorState.placeAngle + Math.PI * 0.25) % (Math.PI * 2);
    refs.btnRot.textContent = `🔄 Rotate (${Math.round((editorState.placeAngle * 180) / Math.PI)}°)`;
  });

  refs.btnClearCp.addEventListener('click', () => {
    sound.deleteObject();
    if (app.state) {
      app.state.map.checkpoints = [];
      persistCustomMapFromState();
      showToast('🚩 ROUTE CLEARED — TAP 🚩 CHECKPOINT TO PLACE NEW PATH!');
    }
  });

  refs.btnShareMap.addEventListener('click', async () => {
    sound.uiClick();
    persistCustomMapFromState();
    const code = encodeCustomTrack(save.customTrack);
    const url = await poki.shareableURL({ track: code });
    try {
      await navigator.clipboard.writeText(url);
      showToast('🔗 CUSTOM HOME TRACK LINK COPIED!');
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
      editorState.tool = b.getAttribute('data-tool');
      editorState.roadStart = null;
      root.querySelectorAll('.ht-tool').forEach((el) => el.classList.remove('active'));
      b.classList.add('active');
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
  const mapName = app.state ? app.state.map.cityName : 'Hometown';
  refs.lblCity.textContent = mapName.toUpperCase().slice(0, 16);
  const inEditor = app.state && app.state.mode === 'editor';
  refs.lblEditor.textContent = inEditor ? '🏁 RACE NOW' : 'DESIGN MY HOME MAP';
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

    // Poki UI Rule: Primary non-rewarded button is equal or larger than 🎬 rewarded ad button
    bg.innerHTML = `
      <div class="ht-card">
        <div style="font-size:48px">${app.lastRank === 1 ? '🏆' : '🏁'}</div>
        <h2>${headline}</h2>
        <p class="ht-stat">
          🗺️ ${app.state.map.cityName} • ⏱️ <b>${app.state.raceTimer.toFixed(2)}s</b> • 🪙 <b>+${app.lastPrize}</b>
        </p>
        <div class="ht-btn-row">
          ${
            !app.doubleClaimed
              ? `<button class="ht-btn ht-btn-ad" id="m-dbl">🎬 2x COINS (+${app.lastPrize})</button>`
              : `<button class="ht-btn ht-btn-off" disabled>✅ 2x CLAIMED</button>`
          }
          <button class="ht-btn ht-btn-go" id="m-next">NEXT CITY RACE ▶</button>
        </div>
        <div class="ht-sub-row">
          <button class="ht-btn ht-btn-ghost" id="m-rematch">↻ REMATCH</button>
          <button class="ht-btn ht-btn-ghost" id="m-edit">🗺️ EDIT OBSTACLES</button>
          <button class="ht-btn ht-btn-ghost" id="m-share">🔗 CHALLENGE FRIEND</button>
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
        startRaceOnMap(generateCityMap(nextPreset.id), true);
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
        showToast('🔗 TRACK CHALLENGE LINK COPIED!');
      } catch (_e) {
        showToast('🔗 LINK READY!');
      }
    });
    return;
  }

  if (app.modal === 'cities') {
    const customBtn = save.customTrack
      ? `
        <button class="ht-city-card custom" id="m-load-custom">
          <b>🏠 My Saved Home Track: ${save.customTrack.cityName}</b>
          <span>${save.customTrack.obstacles.length} Obstacles • Tap to Race!</span>
        </button>
      `
      : '';

    const listHTML = CITY_PRESETS.map((p) => {
      const won = save.cityTrophies[p.id];
      return `
        <button class="ht-city-card ${p.id === app.presetId && !app.usingCustomMap ? 'active' : ''}" data-city="${p.id}">
          <b>${won ? '🏆' : '🌍'} ${p.name}</b>
          <span>${p.laps} Laps • ${p.theme.toUpperCase()}</span>
        </button>
      `;
    }).join('');

    bg.innerHTML = `
      <div class="ht-card ht-card-wide">
        <div class="ht-hdr">
          <h2>🌍 SELECT WORLD MAP OR BUILD YOUR HOME</h2>
          <button class="ht-x" id="m-x">✕</button>
        </div>
        ${customBtn}
        <div class="ht-city-grid">${listHTML}</div>
        <div class="ht-sub-row" style="margin-top:14px">
          <button class="ht-btn ht-btn-go" id="m-open-builder">🏠 SEARCH & DESIGN MY HOME STREET ▶</button>
        </div>
      </div>
    `;

    bg.querySelector('#m-x').addEventListener('click', () => {
      sound.uiClick();
      closeModal();
    });

    const loadCustom = bg.querySelector('#m-load-custom');
    if (loadCustom) {
      loadCustom.addEventListener('click', () => {
        sound.uiClick();
        app.usingCustomMap = true;
        startRaceOnMap(generateCityMap(save.customTrack.cityName, save.customTrack), true);
      });
    }

    bg.querySelector('#m-open-builder').addEventListener('click', () => {
      sound.uiClick();
      enterMapEditor();
    });

    bg.querySelectorAll('[data-city]').forEach((b) => {
      b.addEventListener('click', () => {
        sound.uiClick();
        const cid = b.getAttribute('data-city');
        app.presetId = cid;
        app.usingCustomMap = false;
        save.selectedPreset = cid;
        writeSave(save);
        runCommercialTransition(() => startRaceOnMap(generateCityMap(cid), true));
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
  app.toastTimer = 2.4;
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

    /* Open-Map & Home Obstacle Designer Dock */
    .ht-editor-dock {
      position: fixed; bottom: 10px; left: 50%; transform: translateX(-50%);
      background: rgba(15, 23, 42, 0.9); border: 3px solid #38bdf8;
      border-radius: 22px; padding: 10px 14px; width: min(96vw, 1060px);
      pointer-events: auto; backdrop-filter: blur(6px);
    }
    .ht-search-row {
      display: flex; align-items: center; gap: 7px; flex-wrap: wrap;
      margin-bottom: 8px; color: #f8fafc; font-weight: 800; font-size: 13px;
    }
    #city-input {
      border: 2px solid #38bdf8; border-radius: 10px; padding: 6px 10px;
      font-weight: 800; font-size: 13px; background: #ffffff; color: #0f172a;
      min-width: 190px; user-select: text; -webkit-user-select: text;
    }
    .ht-mini-btn {
      border: 2px solid #0f172a; border-radius: 10px; padding: 6px 10px;
      font-weight: 900; font-size: 12px; background: #e2e8f0; color: #0f172a; cursor: pointer;
    }
    .ht-green { background: #38bdf8; }
    .ht-race-go { background: #4ade80; font-size: 13px; margin-left: auto; padding: 7px 14px; }
    .ht-tools-strip {
      display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px;
    }
    .ht-tool {
      border: 2px solid #334155; border-radius: 12px; background: #1e293b;
      color: #f8fafc; padding: 6px 9px; display: flex; flex-direction: column;
      align-items: center; min-width: 72px; cursor: pointer; font-size: 17px;
    }
    .ht-tool small { font-size: 10px; font-weight: 800; margin-top: 2px; white-space: nowrap; }
    .ht-tool.active { background: #fde047; color: #0f172a; border-color: #ffffff; }

    .ht-emote-bar {
      position: fixed; left: 14px; bottom: 14px; display: flex; gap: 6px; pointer-events: auto;
    }
    .ht-emote {
      width: 38px; height: 38px; border-radius: 50%; border: 2px solid #0f172a;
      background: rgba(255,255,255,0.9); font-size: 18px; cursor: pointer;
    }

    /* Touch Controls */
    .ht-touch-layer { position: fixed; inset: 0; pointer-events: none; }
    .ht-tgroup { position: fixed; bottom: 22px; display: flex; gap: 10px; align-items: flex-end; pointer-events: auto; }
    .ht-tleft { left: 18px; bottom: 58px; }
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
    .ht-card-wide { max-width: 680px; }
    .ht-hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    .ht-card h2 { font-size: 21px; font-weight: 900; color: #0f172a; }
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
    /* Poki Hierarchy Rule: Primary non-rewarded button larger/equal to 🎬 rewarded ad button */
    .ht-btn-go { background: #4ade80; color: #052e16; flex: 1.3; font-size: 16px; }
    .ht-btn-ad { background: #c084fc; color: #ffffff; flex: 1; }
    .ht-btn-off { background: #e2e8f0; color: #64748b; box-shadow: none; }
    .ht-btn-ghost { background: #f1f5f9; color: #0f172a; padding: 9px 13px; font-size: 13px; min-width: auto; }

    .ht-city-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(195px, 1fr)); gap: 9px; }
    .ht-city-card {
      border: 2.5px solid #0f172a; border-radius: 16px; padding: 11px 13px;
      background: #f8fafc; display: flex; flex-direction: column; align-items: flex-start;
      gap: 4px; cursor: pointer; box-shadow: 0 3px 0 #0f172a; text-align: left;
    }
    .ht-city-card.active { background: #fef08a; }
    .ht-city-card.custom { width: 100%; margin-bottom: 10px; background: #e0f2fe; border-color: #0284c7; }
    .ht-city-card span { font-size: 12px; color: #475569; font-weight: 700; }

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

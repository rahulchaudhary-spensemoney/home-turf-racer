// Open Street-Map 2.5D Renderer — Supports 1P Camera, True 2P Split-Screen,
// Interactive Map/Obstacle Designer Zoom View & Live GPS Minimap Radar!

import { MAP_W, MAP_H, getCarSpec } from './maps.js';
import { getRacerTargetPoint } from './physics.js';

export function renderStreetRacer(ctx, canvasW, canvasH, state, editorState) {
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvasW, canvasH);

  if (state.mode === 'editor') {
    // Full-canvas Interactive Open-Map Designer View
    renderCameraView(ctx, 0, 0, canvasW, canvasH, state, {
      camX: editorState.camX,
      camY: editorState.camY,
      zoom: editorState.zoom,
      focusCar: null,
      isEditor: true,
      editorState
    });
    drawMinimap(ctx, canvasW - 196, 74, 180, 128, state, editorState);
  } else if (state.twoPlayer) {
    // TRUE 2-PLAYER SIDE-BY-SIDE SPLIT SCREEN!
    const halfW = Math.floor(canvasW * 0.5);
    const p1 = state.racers[0];
    const p2 = state.racers[1];

    const zoom = Math.max(0.58, Math.min(1.05, canvasH / 760));

    renderCameraView(ctx, 0, 0, halfW - 2, canvasH, state, {
      camX: p1.x,
      camY: p1.y,
      zoom,
      focusCar: p1,
      isEditor: false
    });
    renderCameraView(ctx, halfW + 2, 0, canvasW - halfW - 2, canvasH, state, {
      camX: p2.x,
      camY: p2.y,
      zoom,
      focusCar: p2,
      isEditor: false
    });

    // Center Split Divider Line
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(halfW - 3, 0, 6, canvasH);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(halfW - 1, 0, 2, canvasH);

    // Per-screen HUD overlays
    drawViewportHUD(ctx, 14, 62, halfW - 28, p1, state, 'P1');
    drawViewportHUD(ctx, halfW + 14, 62, halfW - 28, p2, state, 'P2');

    // Shared Bottom-Center GPS Minimap
    drawMinimap(ctx, halfW - 85, canvasH - 134, 170, 120, state, null);
  } else {
    // 1-PLAYER FULL-SCREEN DYNAMIC CAMERA
    const p1 = state.racers[0];
    const speed = Math.hypot(p1.vx, p1.vy);
    const baseZoom = Math.max(0.68, Math.min(1.18, Math.min(canvasW / 1200, canvasH / 720)));
    const dynamicZoom = baseZoom * (1 - Math.min(0.14, speed / 4200));

    renderCameraView(ctx, 0, 0, canvasW, canvasH, state, {
      camX: p1.x + Math.cos(p1.angle) * 55,
      camY: p1.y + Math.sin(p1.angle) * 55,
      zoom: dynamicZoom,
      focusCar: p1,
      isEditor: false
    });

    drawViewportHUD(ctx, 16, 64, 340, p1, state, 'P1');
    drawMinimap(ctx, canvasW - 204, canvasH - 150, 188, 134, state, null);
  }

  // Big 3-2-1-GO! Countdown Banner in Race Mode
  if (state.mode === 'race' && state.countdown > -0.55) {
    const num = Math.ceil(state.countdown);
    const label = num > 0 ? String(num) : 'GO!';
    if (state.countdown > 0 || state.raceTimer < 0.65) {
      ctx.save();
      ctx.font = '900 74px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#0f172a';
      ctx.strokeText(label, canvasW * 0.5, canvasH * 0.34);
      ctx.fillStyle = num > 0 ? '#fde047' : '#4ade80';
      ctx.fillText(label, canvasW * 0.5, canvasH * 0.34);
      ctx.restore();
    }
  }

  ctx.restore();
}

function renderCameraView(ctx, vx, vy, vw, vh, state, opts) {
  const { map } = state;
  const theme = map.theme;

  ctx.save();
  ctx.beginPath();
  ctx.rect(vx, vy, vw, vh);
  ctx.clip();

  // Fill land background
  ctx.fillStyle = theme.land;
  ctx.fillRect(vx, vy, vw, vh);

  const shakeX = !opts.isEditor && state.shake > 0 ? (Math.random() - 0.5) * state.shake * 14 : 0;
  const shakeY = !opts.isEditor && state.shake > 0 ? (Math.random() - 0.5) * state.shake * 14 : 0;

  ctx.translate(vx + vw * 0.5 + shakeX, vy + vh * 0.5 + shakeY);
  ctx.scale(opts.zoom, opts.zoom);
  ctx.translate(-opts.camX, -opts.camY);

  // Outer Map Border Boundary
  ctx.fillStyle = theme.block;
  ctx.beginPath();
  ctx.roundRect(40, 40, MAP_W - 80, MAP_H - 80, 36);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 8;
  ctx.stroke();

  // Subtle GPS Map Coordinate Grid lines
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
  ctx.lineWidth = 2;
  for (let gx = 200; gx < MAP_W; gx += 200) {
    ctx.beginPath();
    ctx.moveTo(gx, 40);
    ctx.lineTo(gx, MAP_H - 40);
    ctx.stroke();
  }
  for (let gy = 200; gy < MAP_H; gy += 200) {
    ctx.beginPath();
    ctx.moveTo(40, gy);
    ctx.lineTo(MAP_W - 40, gy);
    ctx.stroke();
  }

  // Parks & Green Plazas
  for (const pk of map.parks) {
    ctx.fillStyle = theme.park;
    ctx.beginPath();
    ctx.roundRect(pk.x, pk.y, pk.w, pk.h, 24);
    ctx.fill();
    // Little park trees
    ctx.fillStyle = '#22c55e';
    for (let tx = pk.x + 45; tx < pk.x + pk.w - 35; tx += 85) {
      ctx.beginPath();
      ctx.arc(tx, pk.y + 42, 16, 0, Math.PI * 2);
      ctx.arc(tx + 25, pk.y + pk.h - 42, 18, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Rivers & Harbor Water
  for (const wt of map.waters) {
    ctx.fillStyle = theme.water;
    ctx.fillRect(wt.x, wt.y, wt.w, wt.h);
  }

  // Roads: Layer 1 Curbs -> Layer 2 Asphalt -> Layer 3 Dashed Centerlines & Street Names
  const allRoads = [...map.roads, ...(map.customRoads || [])];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const r of allRoads) {
    ctx.strokeStyle = theme.curb;
    ctx.lineWidth = (r.width || 108) + 14;
    ctx.beginPath();
    ctx.moveTo(r.x1, r.y1);
    ctx.lineTo(r.x2, r.y2);
    ctx.stroke();
  }

  for (const r of allRoads) {
    ctx.strokeStyle = theme.road;
    ctx.lineWidth = r.width || 108;
    ctx.beginPath();
    ctx.moveTo(r.x1, r.y1);
    ctx.lineTo(r.x2, r.y2);
    ctx.stroke();
  }

  ctx.setLineDash([18, 18]);
  for (const r of allRoads) {
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(r.x1, r.y1);
    ctx.lineTo(r.x2, r.y2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Street Labels along major roads
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const r of map.roads) {
    if (!r.name) continue;
    const mx = (r.x1 + r.x2) * 0.5;
    const my = (r.y1 + r.y2) * 0.5;
    const ang = Math.atan2(r.y2 - r.y1, r.x2 - r.x1);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.fillText(r.name, 0, -((r.width || 108) * 0.34));
    ctx.restore();
  }

  // Tire Drift Skid Marks
  for (const sk of state.skids) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.38, sk.life * 0.15);
    ctx.translate(sk.x, sk.y);
    ctx.rotate(sk.angle);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-6, -11, 12, 4);
    ctx.fillRect(-6, 7, 12, 4);
    ctx.restore();
  }

  // Editor Route Line connecting Home -> Checkpoints -> Finish!
  if (opts.isEditor) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = 6;
    ctx.setLineDash([14, 10]);
    ctx.lineDashOffset = -state.time * 50;
    ctx.beginPath();
    ctx.moveTo(map.home.x, map.home.y);
    for (const cp of map.checkpoints) ctx.lineTo(cp.x, cp.y);
    ctx.lineTo(map.finish.x, map.finish.y);
    ctx.stroke();
    ctx.restore();
  }

  // Obstacles on the Street
  for (const ob of map.obstacles) {
    if (!ob.taken) drawObstacle(ctx, ob, state.time);
  }

  // Checkpoints & Finish Arch
  map.checkpoints.forEach((cp, idx) => {
    const isNextForFocus = opts.focusCar && !opts.focusCar.finished && opts.focusCar.nextCp === idx;
    drawCheckpointRing(ctx, cp.x, cp.y, idx + 1, isNextForFocus, state.time);
  });

  const focusAimingFinish =
    opts.focusCar && !opts.focusCar.finished && opts.focusCar.nextCp === map.checkpoints.length;
  drawFinishArch(ctx, map.finish.x, map.finish.y, focusAimingFinish, state.time);

  // MY HOME Pin & Starting Garage!
  drawHomePin(ctx, map.home.x, map.home.y, map.cityName, state.time);

  // 2.5D City Buildings
  for (const b of map.buildings) {
    drawBuilding25D(ctx, b, theme);
  }

  // Racers (sorted by z height so airborne jumpers soar cleanly above grounded cars!)
  const sortedCars = [...state.racers].sort((a, b) => a.z - b.z);
  for (const car of sortedCars) {
    drawCar25D(ctx, car, state.time);
  }

  // GPS Directional Arrow Ring around Focus Car pointing to Next Target!
  if (opts.focusCar && !opts.focusCar.finished) {
    const target = getRacerTargetPoint(opts.focusCar, map);
    const ang = Math.atan2(target.y - opts.focusCar.y, target.x - opts.focusCar.x);
    ctx.save();
    ctx.translate(opts.focusCar.x + Math.cos(ang) * 58, opts.focusCar.y + Math.sin(ang) * 58);
    ctx.rotate(ang);
    ctx.fillStyle = opts.focusCar.nextCp === map.checkpoints.length ? '#4ade80' : '#38bdf8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(-9, -10);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Particles
  for (const pt of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / (pt.maxLife || 0.4));
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Live Road-Drawing or Tool Placement Ghost in Editor Mode
  if (opts.isEditor && opts.editorState) {
    const ed = opts.editorState;
    if (ed.roadStart) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
      ctx.lineWidth = 108;
      ctx.beginPath();
      ctx.moveTo(ed.roadStart.x, ed.roadStart.y);
      ctx.lineTo(ed.cursorWorldX, ed.cursorWorldY);
      ctx.stroke();
    } else if (ed.cursorInside) {
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ed.cursorWorldX, ed.cursorWorldY, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawBuilding25D(ctx, b, theme) {
  const h3 = b.height3d || 20;
  // Drop shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.beginPath();
  ctx.roundRect(b.x + 10, b.y + 12, b.w, b.h, 14);
  ctx.fill();

  // Extruded front wall
  ctx.fillStyle = theme.wall;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, 14);
  ctx.fill();
  ctx.stroke();

  // Raised Roof Deck
  ctx.fillStyle = b.roof;
  ctx.beginPath();
  ctx.roundRect(b.x, b.y - h3, b.w, b.h, 14);
  ctx.fill();
  ctx.stroke();

  // Roof inner trim
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(b.x + 10, b.y - h3 + 10, Math.max(10, b.w - 20), Math.max(10, b.h - 20), 8);
  ctx.stroke();
}

function drawHomePin(ctx, x, y, cityName, time) {
  const bob = Math.sin(time * 4) * 5;
  ctx.save();
  ctx.translate(x, y);

  // Starting Grid Pad on street
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 4;
  ctx.setLineDash([10, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Floating GPS Home Pin badge
  ctx.translate(0, -52 + bob);
  ctx.fillStyle = '#ef4444';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(-64, -22, 128, 38, 19);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🏠 HOME START', 0, -3);
  ctx.restore();
}

function drawCheckpointRing(ctx, x, y, num, isActive, time) {
  const pulse = isActive ? 1 + Math.sin(time * 7) * 0.09 : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pulse, pulse);

  ctx.fillStyle = isActive ? 'rgba(56, 189, 248, 0.24)' : 'rgba(148, 163, 184, 0.14)';
  ctx.strokeStyle = isActive ? '#38bdf8' : '#94a3b8';
  ctx.lineWidth = isActive ? 6 : 4;
  ctx.beginPath();
  ctx.arc(0, 0, 68, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isActive ? '#0284c7' : '#475569';
  ctx.beginPath();
  ctx.roundRect(-30, -16, 60, 32, 16);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`🚩 ${num}`, 0, 0);
  ctx.restore();
}

function drawFinishArch(ctx, x, y, isActive, time) {
  const pulse = isActive ? 1 + Math.sin(time * 8) * 0.08 : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pulse, pulse);

  // Checkered Banner Strip
  const w = 116;
  const h = 28;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(-w * 0.5, -h * 0.5, w, h, 8);
  ctx.fill();

  const sq = 14;
  ctx.fillStyle = '#0f172a';
  for (let gx = -w * 0.5 + 4; gx < w * 0.5 - 8; gx += sq * 2) {
    ctx.fillRect(gx, -h * 0.5 + 3, sq, 11);
    ctx.fillRect(gx + sq, -h * 0.5 + 14, sq, 11);
  }
  ctx.stroke();

  if (isActive) {
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 76, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawObstacle(ctx, ob, time) {
  ctx.save();
  ctx.translate(ob.x, ob.y);
  ctx.rotate(ob.angle || 0);

  if (ob.kind === 'boost') {
    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-34, -22, 68, 44, 10);
    ctx.fill();
    ctx.stroke();

    const glow = 0.55 + Math.sin(time * 12) * 0.35;
    ctx.strokeStyle = `rgba(254, 240, 138, ${glow})`;
    ctx.lineWidth = 4;
    for (let x = -16; x <= 12; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x - 6, -12);
      ctx.lineTo(x + 6, 0);
      ctx.lineTo(x - 6, 12);
      ctx.stroke();
    }
  } else if (ob.kind === 'ramp') {
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-32, -24, 64, 48, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(-16, -14);
    ctx.lineTo(18, 0);
    ctx.lineTo(-16, 14);
    ctx.closePath();
    ctx.fill();
  } else if (ob.kind === 'bumper') {
    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
  } else if (ob.kind === 'oil') {
    ctx.fillStyle = '#1e1b4b';
    ctx.beginPath();
    ctx.ellipse(0, 0, 34, 24, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(192, 132, 252, 0.45)';
    ctx.beginPath();
    ctx.ellipse(-7, -5, 14, 8, 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (ob.kind === 'mud') {
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 44, 34, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (ob.kind === 'coin') {
    const bob = Math.sin(time * 6 + ob.x) * 3;
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, bob, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (ob.kind === 'cone') {
    ctx.fillStyle = '#fb923c';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawCar25D(ctx, car, time) {
  const spec = getCarSpec(car.carId);
  const jumpScale = 1 + Math.min(0.45, car.z / 110);

  ctx.save();

  // Separated Ground Shadow (moves offset when jumping off stunt ramps!)
  ctx.save();
  ctx.translate(car.x + car.z * 0.35 + 4, car.y + car.z * 0.45 + 6);
  ctx.rotate(car.angle);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
  ctx.beginPath();
  ctx.roundRect(-23, -14, 46, 28, 9);
  ctx.fill();
  ctx.restore();

  // Elevated Car Body
  ctx.translate(car.x, car.y - car.z * 0.55);
  ctx.scale(jumpScale, jumpScale);

  ctx.save();
  ctx.rotate(car.angle);

  // 4 Tires
  ctx.fillStyle = '#0f172a';
  const wheelW = spec.id === 'monster' ? 12 : 9;
  const wheelH = spec.id === 'monster' ? 7 : 5;
  ctx.fillRect(-17, -16, wheelW, wheelH);
  ctx.fillRect(9, -16, wheelW, wheelH);
  ctx.fillRect(-17, 11, wheelW, wheelH);
  ctx.fillRect(9, 11, wheelW, wheelH);

  // Chassis Body
  ctx.fillStyle = spec.color;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-23, -13, 46, 26, 9);
  ctx.fill();
  ctx.stroke();

  // Racing Stripe
  ctx.fillStyle = spec.stripe;
  ctx.fillRect(-20, -3, 40, 6);

  // Cabin Windshield
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(-8, -9, 20, 18, 5);
  ctx.fill();

  ctx.fillStyle = '#bae6fd';
  ctx.beginPath();
  ctx.roundRect(1, -7, 9, 14, 3);
  ctx.fill();

  // Police Flashing Lightbar
  if (spec.siren) {
    ctx.fillStyle = Math.floor(time * 10) % 2 === 0 ? '#ef4444' : '#38bdf8';
    ctx.fillRect(-3, -8, 5, 16);
  }

  // Headlights
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(20, -10, 3, 5);
  ctx.fillRect(20, 5, 3, 5);

  ctx.restore(); // end car rotation

  // Player / Rank Floating Tag
  ctx.fillStyle = car.id === 1 ? '#0284c7' : car.id === 2 && !car.isBot ? '#be123c' : '#334155';
  ctx.beginPath();
  ctx.roundRect(-20, -33, 40, 16, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(car.name, 0, -25);

  // Emoji Horn Emote Bubble
  if (car.emote && car.emoteTimer > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-18, -68, 36, 30, 12);
    ctx.fill();
    ctx.stroke();
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText(car.emote, 0, -52);
  }

  ctx.restore();
}

function drawViewportHUD(ctx, x, y, maxW, car, state, label) {
  ctx.save();
  const rankLabels = ['1ST 🥇', '2ND 🥈', '3RD 🥉', '4TH'];
  const rankStr = rankLabels[(car.rank || 1) - 1] || `${car.rank}TH`;
  const spdKmh = Math.round(Math.hypot(car.vx, car.vy) * 0.36);

  // Compact translucent racing cluster
  const w = Math.min(maxW, 275);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, 58, 16);
  ctx.fill();

  ctx.fillStyle = '#fde047';
  ctx.font = '900 16px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${label} • ${rankStr}`, x + 12, y + 22);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'right';
  const lapInfo =
    state.mode === 'race' ? `LAP ${car.lap}/${state.map.laps} • ${spdKmh} KM/H` : `${spdKmh} KM/H`;
  ctx.fillText(lapInfo, x + w - 12, y + 22);

  // Nitro Gauge Bar
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.roundRect(x + 12, y + 34, w - 24, 13, 6);
  ctx.fill();

  const nitroW = Math.max(4, ((w - 24) * car.nitro) / 100);
  ctx.fillStyle = car.nitroActive ? '#fb923c' : '#38bdf8';
  ctx.beginPath();
  ctx.roundRect(x + 12, y + 34, nitroW, 13, 6);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 9.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🔥 NITRO BOOST', x + w * 0.5, y + 43.5);
  ctx.restore();
}

function drawMinimap(ctx, x, y, w, h, state, editorState) {
  const { map } = state;
  const sx = w / MAP_W;
  const sy = h / MAP_H;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fill();
  ctx.stroke();

  ctx.translate(x, y);

  // Minimap Roads
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (const r of [...map.roads, ...(map.customRoads || [])]) {
    ctx.beginPath();
    ctx.moveTo(r.x1 * sx, r.y1 * sy);
    ctx.lineTo(r.x2 * sx, r.y2 * sy);
    ctx.stroke();
  }

  // Minimap Checkpoints & Finish
  for (const cp of map.checkpoints) {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(cp.x * sx, cp.y * sy, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#4ade80';
  ctx.fillRect(map.finish.x * sx - 4, map.finish.y * sy - 4, 8, 8);

  // Home dot
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(map.home.x * sx, map.home.y * sy, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Racer dots
  for (const car of state.racers) {
    ctx.fillStyle = car.id === 1 ? '#fde047' : car.id === 2 && !car.isBot ? '#f43f5e' : '#ffffff';
    ctx.beginPath();
    ctx.arc(car.x * sx, car.y * sy, car.isBot ? 3 : 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Editor Camera Viewport Box
  if (editorState) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5;
    const vw = (window.innerWidth / editorState.zoom) * sx;
    const vh = (window.innerHeight / editorState.zoom) * sy;
    ctx.strokeRect(editorState.camX * sx - vw * 0.5, editorState.camY * sy - vh * 0.5, vw, vh);
  }

  ctx.restore();
}

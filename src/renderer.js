// Real OpenStreetMap Slippy-Tile + 2.5D Street Racing Renderer
// Supports:
// 1. Live sub-pixel-aligned OpenStreetMap tiles (tile.openstreetmap.org)
// 2. Real Overpass drivable street & polygon building highlights
// 3. 1P Dynamic Camera, True 2P Side-by-Side Split-Screen, & Full Open-Map Track Designer!

import { MAP_W, MAP_H, getCarSpec } from './maps.js';
import {
  OSM_ZOOM,
  TILE_SIZE,
  TILE_DISPLAY_SCALE,
  WORLD_HALF,
  osmTiles
} from './osm.js';
import { getRacerTargetPoint } from './physics.js';

export function renderStreetRacer(ctx, canvasW, canvasH, state, editorState) {
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvasW, canvasH);

  if (state.mode === 'editor') {
    renderCameraView(ctx, 0, 0, canvasW, canvasH, state, {
      camX: editorState.camX,
      camY: editorState.camY,
      zoom: editorState.zoom,
      focusCar: null,
      isEditor: true,
      editorState
    });
    drawMinimap(ctx, canvasW - 196, 70, 180, 180, state, editorState);
  } else if (state.twoPlayer) {
    const halfW = Math.floor(canvasW * 0.5);
    const p1 = state.racers[0];
    const p2 = state.racers[1];
    const zoom = Math.max(0.62, Math.min(1.08, canvasH / 720));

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

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(halfW - 3, 0, 6, canvasH);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(halfW - 1, 0, 2, canvasH);

    drawViewportHUD(ctx, 14, 62, halfW - 28, p1, state, 'P1');
    drawViewportHUD(ctx, halfW + 14, 62, halfW - 28, p2, state, 'P2');
    drawMinimap(ctx, halfW - 80, canvasH - 178, 160, 160, state, null);
  } else {
    const p1 = state.racers[0];
    const speed = Math.hypot(p1.vx, p1.vy);
    const baseZoom = Math.max(0.72, Math.min(1.2, Math.min(canvasW / 1180, canvasH / 700)));
    const dynamicZoom = baseZoom * (1 - Math.min(0.14, speed / 4200));

    renderCameraView(ctx, 0, 0, canvasW, canvasH, state, {
      camX: p1.x + Math.cos(p1.angle) * 50,
      camY: p1.y + Math.sin(p1.angle) * 50,
      zoom: dynamicZoom,
      focusCar: p1,
      isEditor: false
    });

    drawViewportHUD(ctx, 16, 64, 340, p1, state, 'P1');
    drawMinimap(ctx, canvasW - 196, canvasH - 208, 180, 180, state, null);
  }

  // Official OpenStreetMap Attribution Pill (Required by OSM License!)
  drawOsmAttribution(ctx, canvasW, canvasH, state.map);

  // Race 3-2-1-GO! Countdown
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

  ctx.fillStyle = theme.land;
  ctx.fillRect(vx, vy, vw, vh);

  const shakeX = !opts.isEditor && state.shake > 0 ? (Math.random() - 0.5) * state.shake * 14 : 0;
  const shakeY = !opts.isEditor && state.shake > 0 ? (Math.random() - 0.5) * state.shake * 14 : 0;

  ctx.translate(vx + vw * 0.5 + shakeX, vy + vh * 0.5 + shakeY);
  ctx.scale(opts.zoom, opts.zoom);
  ctx.translate(-opts.camX, -opts.camY);

  // 1. REAL OPENSTREETMAP SLIPPY RASTER TILES!
  const anyTilesDrawn = drawVisibleOsmTiles(ctx, map, opts.camX, opts.camY, vw / opts.zoom, vh / opts.zoom);

  // Playable Neighborhood Boundary Frame
  ctx.strokeStyle = 'rgba(2, 132, 199, 0.7)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(60, 60, MAP_W - 120, MAP_H - 120, 28);
  ctx.stroke();

  // 2. Real Overpass Drivable Streets Overlay
  // Semi-translucent when real OSM tiles are loaded underneath so real map names & details shine through!
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const osmRoadAlpha = anyTilesDrawn ? 0.36 : 0.92;
  ctx.save();
  ctx.globalAlpha = osmRoadAlpha;
  for (const r of map.roads) {
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = r.width || 68;
    ctx.beginPath();
    ctx.moveTo(r.x1, r.y1);
    ctx.lineTo(r.x2, r.y2);
    ctx.stroke();
  }
  ctx.restore();

  // Dashed yellow racing centerline along drivable OSM streets
  ctx.save();
  ctx.globalAlpha = anyTilesDrawn ? 0.55 : 0.85;
  ctx.setLineDash([16, 18]);
  for (const r of map.roads) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(r.x1, r.y1);
    ctx.lineTo(r.x2, r.y2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  // 3. Player-Paved Custom Roads / Shortcuts (Solid Asphalt so custom shortcuts stand out clearly!)
  for (const cr of map.customRoads || []) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = (cr.width || 76) + 10;
    ctx.beginPath();
    ctx.moveTo(cr.x1, cr.y1);
    ctx.lineTo(cr.x2, cr.y2);
    ctx.stroke();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = cr.width || 76;
    ctx.beginPath();
    ctx.moveTo(cr.x1, cr.y1);
    ctx.lineTo(cr.x2, cr.y2);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([14, 14]);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cr.x1, cr.y1);
    ctx.lineTo(cr.x2, cr.y2);
    ctx.stroke();
    ctx.restore();
  }

  // 4. Real OpenStreetMap Building Footprints (subtle 2.5D translucent roofs)
  for (const b of map.buildings) {
    drawOsmBuilding(ctx, b, anyTilesDrawn);
  }

  // 5. Tire Drift Skid Marks
  for (const sk of state.skids) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.42, sk.life * 0.16);
    ctx.translate(sk.x, sk.y);
    ctx.rotate(sk.angle);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-5, -9, 10, 3.5);
    ctx.fillRect(-5, 5.5, 10, 3.5);
    ctx.restore();
  }

  // 6. Route Preview Ribbon in OpenStreetMap Designer Mode
  if (opts.isEditor) {
    ctx.save();
    ctx.strokeStyle = 'rgba(2, 132, 199, 0.88)';
    ctx.lineWidth = 7;
    ctx.setLineDash([16, 10]);
    ctx.lineDashOffset = -state.time * 55;
    ctx.beginPath();
    ctx.moveTo(map.home.x, map.home.y);
    for (const cp of map.checkpoints) ctx.lineTo(cp.x, cp.y);
    ctx.lineTo(map.finish.x, map.finish.y);
    ctx.stroke();
    ctx.restore();
  }

  // 7. Placed Racing Obstacles
  for (const ob of map.obstacles) {
    if (!ob.taken) drawObstacle(ctx, ob, state.time);
  }

  // 8. Checkpoints, Finish Arch & MY HOME GPS Pin
  map.checkpoints.forEach((cp, idx) => {
    const isNext = opts.focusCar && !opts.focusCar.finished && opts.focusCar.nextCp === idx;
    drawCheckpointRing(ctx, cp.x, cp.y, idx + 1, isNext, state.time);
  });

  const aimingFinish =
    opts.focusCar && !opts.focusCar.finished && opts.focusCar.nextCp === map.checkpoints.length;
  drawFinishArch(ctx, map.finish.x, map.finish.y, aimingFinish, state.time);

  drawHomePin(ctx, map.home.x, map.home.y, state.time);

  // 9. Cars (sorted by z jump height)
  const sortedCars = [...state.racers].sort((a, b) => a.z - b.z);
  for (const car of sortedCars) {
    drawCar25D(ctx, car, state.time);
  }

  // 10. GPS Waypoint Compass Arrow around Focus Car
  if (opts.focusCar && !opts.focusCar.finished) {
    const target = getRacerTargetPoint(opts.focusCar, map);
    const ang = Math.atan2(target.y - opts.focusCar.y, target.x - opts.focusCar.x);
    ctx.save();
    ctx.translate(opts.focusCar.x + Math.cos(ang) * 54, opts.focusCar.y + Math.sin(ang) * 54);
    ctx.rotate(ang);
    ctx.fillStyle = opts.focusCar.nextCp === map.checkpoints.length ? '#22c55e' : '#0284c7';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.8;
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

  // 11. Sparks & Exhaust Particles
  for (const pt of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / (pt.maxLife || 0.4));
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 12. Editor Cursor & Custom Road Preview
  if (opts.isEditor && opts.editorState) {
    const ed = opts.editorState;
    if (ed.roadStart) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 76;
      ctx.beginPath();
      ctx.moveTo(ed.roadStart.x, ed.roadStart.y);
      ctx.lineTo(ed.cursorWorldX, ed.cursorWorldY);
      ctx.stroke();
    } else if (ed.cursorInside) {
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ed.cursorWorldX, ed.cursorWorldY, 32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawVisibleOsmTiles(ctx, map, camX, camY, viewWorldW, viewWorldH) {
  if (!map.proj) return false;

  const tileWorldSpan = TILE_SIZE * TILE_DISPLAY_SCALE;
  const minWorldX = camX - viewWorldW * 0.55;
  const maxWorldX = camX + viewWorldW * 0.55;
  const minWorldY = camY - viewWorldH * 0.55;
  const maxWorldY = camY + viewWorldH * 0.55;

  const minGx = map.proj.centerGx + (minWorldX - WORLD_HALF) / TILE_DISPLAY_SCALE;
  const maxGx = map.proj.centerGx + (maxWorldX - WORLD_HALF) / TILE_DISPLAY_SCALE;
  const minGy = map.proj.centerGy + (minWorldY - WORLD_HALF) / TILE_DISPLAY_SCALE;
  const maxGy = map.proj.centerGy + (maxWorldY - WORLD_HALF) / TILE_DISPLAY_SCALE;

  const tx0 = Math.floor(minGx / TILE_SIZE);
  const tx1 = Math.floor(maxGx / TILE_SIZE);
  const ty0 = Math.floor(minGy / TILE_SIZE);
  const ty1 = Math.floor(maxGy / TILE_SIZE);

  // Guard max tiles drawn per frame when zoomed way out
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 81) return false;

  let drawnCount = 0;
  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) {
      const wx = WORLD_HALF + (tx * TILE_SIZE - map.proj.centerGx) * TILE_DISPLAY_SCALE;
      const wy = WORLD_HALF + (ty * TILE_SIZE - map.proj.centerGy) * TILE_DISPLAY_SCALE;
      const entry = osmTiles.getTile(OSM_ZOOM, tx, ty);

      if (entry && entry.loaded && typeof ctx.drawImage === 'function') {
        // Overlap by 0.6px to avoid hairline subpixel seams between adjacent slippy tiles
        ctx.drawImage(entry.img, wx, wy, tileWorldSpan + 0.6, tileWorldSpan + 0.6);
        drawnCount++;
      } else {
        // Clean cartographic placeholder grid cell while real OSM tile downloads
        ctx.fillStyle = '#f2efe9';
        ctx.fillRect(wx, wy, tileWorldSpan, tileWorldSpan);
        ctx.strokeStyle = 'rgba(148,163,184,0.25)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(wx, wy, tileWorldSpan, tileWorldSpan);
      }
    }
  }
  return drawnCount > 0;
}

function drawOsmBuilding(ctx, b, hasRealTiles) {
  ctx.save();
  if (b.poly && b.poly.length >= 3) {
    const h3 = hasRealTiles ? 6 : (b.height3d || 12);
    ctx.fillStyle = hasRealTiles ? 'rgba(249, 115, 22, 0.16)' : (b.roof || 'rgba(248,113,113,0.45)');
    ctx.strokeStyle = hasRealTiles ? 'rgba(234, 88, 12, 0.55)' : '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(b.poly[0].x, b.poly[0].y - h3);
    for (let i = 1; i < b.poly.length; i++) {
      ctx.lineTo(b.poly[i].x, b.poly[i].y - h3);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = b.roof || 'rgba(248,113,113,0.4)';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 10);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawHomePin(ctx, x, y, time) {
  const bob = Math.sin(time * 4) * 5;
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = 'rgba(239, 68, 68, 0.18)';
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 4;
  ctx.setLineDash([10, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.translate(0, -48 + bob);
  ctx.fillStyle = '#ef4444';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(-62, -20, 124, 36, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 12.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🏠 MY HOME', 0, -2);
  ctx.restore();
}

function drawCheckpointRing(ctx, x, y, num, isActive, time) {
  const pulse = isActive ? 1 + Math.sin(time * 7) * 0.09 : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pulse, pulse);

  ctx.fillStyle = isActive ? 'rgba(2, 132, 199, 0.25)' : 'rgba(71, 85, 105, 0.18)';
  ctx.strokeStyle = isActive ? '#0284c7' : '#475569';
  ctx.lineWidth = isActive ? 6 : 4;
  ctx.beginPath();
  ctx.arc(0, 0, 64, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isActive ? '#0284c7' : '#334155';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(-30, -15, 60, 30, 15);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 13.5px system-ui, sans-serif';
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

  const w = 108;
  const h = 26;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(-w * 0.5, -h * 0.5, w, h, 8);
  ctx.fill();

  const sq = 13;
  ctx.fillStyle = '#0f172a';
  for (let gx = -w * 0.5 + 4; gx < w * 0.5 - 8; gx += sq * 2) {
    ctx.fillRect(gx, -h * 0.5 + 3, sq, 10);
    ctx.fillRect(gx + sq, -h * 0.5 + 13, sq, 10);
  }
  ctx.stroke();

  if (isActive) {
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 72, 0, Math.PI * 2);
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
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-30, -20, 60, 40, 10);
    ctx.fill();
    ctx.stroke();

    const glow = 0.55 + Math.sin(time * 12) * 0.35;
    ctx.strokeStyle = `rgba(254, 240, 138, ${glow})`;
    ctx.lineWidth = 3.8;
    for (let x = -14; x <= 10; x += 12) {
      ctx.beginPath();
      ctx.moveTo(x - 5, -10);
      ctx.lineTo(x + 5, 0);
      ctx.lineTo(x - 5, 10);
      ctx.stroke();
    }
  } else if (ob.kind === 'ramp') {
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-28, -21, 56, 42, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(-14, -12);
    ctx.lineTo(16, 0);
    ctx.lineTo(-14, 12);
    ctx.closePath();
    ctx.fill();
  } else if (ob.kind === 'bumper') {
    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fill();
  } else if (ob.kind === 'oil') {
    ctx.fillStyle = '#1e1b4b';
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 31, 22, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (ob.kind === 'mud') {
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 40, 30, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (ob.kind === 'coin') {
    const bob = Math.sin(time * 6 + ob.x) * 3;
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, bob, 14, 0, Math.PI * 2);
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

  ctx.save();
  ctx.translate(car.x + car.z * 0.35 + 4, car.y + car.z * 0.45 + 5);
  ctx.rotate(car.angle);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
  ctx.beginPath();
  ctx.roundRect(-20, -12, 40, 24, 8);
  ctx.fill();
  ctx.restore();

  ctx.translate(car.x, car.y - car.z * 0.55);
  ctx.scale(jumpScale, jumpScale);

  ctx.save();
  ctx.rotate(car.angle);

  ctx.fillStyle = '#0f172a';
  const wheelW = spec.id === 'monster' ? 11 : 8;
  const wheelH = spec.id === 'monster' ? 6 : 4.5;
  ctx.fillRect(-15, -14, wheelW, wheelH);
  ctx.fillRect(8, -14, wheelW, wheelH);
  ctx.fillRect(-15, 9.5, wheelW, wheelH);
  ctx.fillRect(8, 9.5, wheelW, wheelH);

  ctx.fillStyle = spec.color;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.roundRect(-20, -11, 40, 22, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = spec.stripe;
  ctx.fillRect(-17, -2.5, 34, 5);

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(-7, -8, 17, 16, 4);
  ctx.fill();

  ctx.fillStyle = '#bae6fd';
  ctx.beginPath();
  ctx.roundRect(1, -6, 8, 12, 2.5);
  ctx.fill();

  if (spec.siren) {
    ctx.fillStyle = Math.floor(time * 10) % 2 === 0 ? '#ef4444' : '#38bdf8';
    ctx.fillRect(-2.5, -7, 4.5, 14);
  }

  ctx.fillStyle = '#fef08a';
  ctx.fillRect(17, -8.5, 3, 4);
  ctx.fillRect(17, 4.5, 3, 4);

  ctx.restore();

  if (car.name) {
    ctx.fillStyle = car.id === 1 ? '#0284c7' : car.id === 2 && !car.isBot ? '#be123c' : '#334155';
    ctx.beginPath();
    ctx.roundRect(-19, -31, 38, 15, 7);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(car.name, 0, -23.5);
  }

  if (car.emote && car.emoteTimer > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-18, -64, 36, 30, 12);
    ctx.fill();
    ctx.stroke();
    ctx.font = '18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(car.emote, 0, -48);
  }

  ctx.restore();
}

function drawViewportHUD(ctx, x, y, maxW, car, state, label) {
  ctx.save();
  const rankLabels = ['1ST 🥇', '2ND 🥈', '3RD 🥉', '4TH'];
  const rankStr = rankLabels[(car.rank || 1) - 1] || `${car.rank}TH`;
  const spdKmh = Math.round(Math.hypot(car.vx, car.vy) * 0.36);

  const w = Math.min(maxW, 285);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, 68, 16);
  ctx.fill();

  ctx.fillStyle = '#fde047';
  ctx.font = '900 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${label} • ${rankStr}`, x + 12, y + 21);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 12.5px system-ui, sans-serif';
  ctx.textAlign = 'right';
  const lapInfo =
    state.mode === 'race' ? `LAP ${car.lap}/${state.map.laps} • ${spdKmh} KM/H` : `${spdKmh} KM/H`;
  ctx.fillText(lapInfo, x + w - 12, y + 21);

  // Live GPS Coordinates Badge
  if (state.map.proj) {
    const ll = state.map.proj.worldToLatLon(car.x, car.y);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`📍 ${ll.lat.toFixed(5)}°, ${ll.lon.toFixed(5)}°`, x + 12, y + 36);
  }

  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.roundRect(x + 12, y + 46, w - 24, 13, 6);
  ctx.fill();

  const nitroW = Math.max(4, ((w - 24) * car.nitro) / 100);
  ctx.fillStyle = car.nitroActive ? '#fb923c' : '#38bdf8';
  ctx.beginPath();
  ctx.roundRect(x + 12, y + 46, nitroW, 13, 6);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 9.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🔥 NITRO BOOST', x + w * 0.5, y + 55.5);
  ctx.restore();
}

function drawMinimap(ctx, x, y, w, h, state, editorState) {
  const { map } = state;
  const sx = w / MAP_W;
  const sy = h / MAP_H;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fill();
  ctx.stroke();

  ctx.translate(x, y);

  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  for (const r of [...map.roads, ...(map.customRoads || [])]) {
    ctx.beginPath();
    ctx.moveTo(r.x1 * sx, r.y1 * sy);
    ctx.lineTo(r.x2 * sx, r.y2 * sy);
    ctx.stroke();
  }

  for (const cp of map.checkpoints) {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(cp.x * sx, cp.y * sy, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#4ade80';
  ctx.fillRect(map.finish.x * sx - 4, map.finish.y * sy - 4, 8, 8);

  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(map.home.x * sx, map.home.y * sy, 4.5, 0, Math.PI * 2);
  ctx.fill();

  for (const car of state.racers) {
    ctx.fillStyle = car.id === 1 ? '#fde047' : car.id === 2 && !car.isBot ? '#f43f5e' : '#ffffff';
    ctx.beginPath();
    ctx.arc(car.x * sx, car.y * sy, car.isBot ? 2.8 : 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (editorState) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5;
    const vw = (window.innerWidth / editorState.zoom) * sx;
    const vh = (window.innerHeight / editorState.zoom) * sy;
    ctx.strokeRect(editorState.camX * sx - vw * 0.5, editorState.camY * sy - vh * 0.5, vw, vh);
  }

  ctx.restore();
}

function drawOsmAttribution(ctx, canvasW, canvasH, map) {
  ctx.save();
  const status = map.hasOverpassVectors ? 'LIVE OSM STREETS' : 'OSM TILES';
  const text = `© OpenStreetMap contributors • ${status} (${map.centerLat.toFixed(4)}, ${map.centerLon.toFixed(4)})`;
  ctx.font = '700 11px system-ui, sans-serif';
  const tw = ctx.measureText(text).width + 18;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.beginPath();
  ctx.roundRect(canvasW - tw - 10, canvasH - 24, tw, 19, 8);
  ctx.fill();
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvasW - 18, canvasH - 14.5);
  ctx.restore();
}

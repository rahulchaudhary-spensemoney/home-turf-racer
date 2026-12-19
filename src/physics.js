// Real OpenStreetMap Drift Physics, Polygon Building Collisions, 2.5D Jumps & OSM Street-Graph AI

import { MAP_W, MAP_H, getCarSpec, isPointOnAnyRoad } from './maps.js';

export function createRacer({ id, name, carId, x, y, angle = 0, isBot = false, botSkill = 1 }) {
  return {
    id,
    name,
    carId,
    isBot,
    botSkill,
    x,
    y,
    z: 0,
    vz: 0,
    vx: 0,
    vy: 0,
    angle,
    r: 17,
    nitro: 65,
    nitroActive: false,
    boostPadTimer: 0,
    spinTimer: 0,
    bumpCooldown: 0,
    rampCooldown: 0,
    drifting: false,
    lap: 1,
    nextCp: 0,
    finished: false,
    finishTime: 0,
    rank: id,
    emote: null,
    emoteTimer: 0,
    aiWander: (Math.random() - 0.5) * 0.2,
    aiWaypoints: [],
    aiTargetKey: ''
  };
}

export function triggerCarEmote(racer, emoji) {
  racer.emote = emoji;
  racer.emoteTimer = 2.0;
}

export function getRacerTargetPoint(racer, map) {
  if (racer.nextCp < map.checkpoints.length) {
    return map.checkpoints[racer.nextCp];
  }
  return map.finish;
}

export function stepRaceSimulation(state, inputs, dt, callbacks) {
  state.time += dt;
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 3.5);

  if (state.mode === 'race' && state.countdown > 0) {
    const prevCeil = Math.ceil(state.countdown);
    state.countdown = Math.max(0, state.countdown - dt);
    const nextCeil = Math.ceil(state.countdown);
    if (nextCeil !== prevCeil) {
      callbacks.onCountdownTick(nextCeil === 0);
    }
    updateParticlesAndSkids(state, dt);
    return;
  }

  if (state.mode === 'race' && !state.allHumansFinished) {
    state.raceTimer += dt;
  }

  const allRoads = [...state.map.roads, ...(state.map.customRoads || [])];

  for (const car of state.racers) {
    if (car.emoteTimer > 0) {
      car.emoteTimer -= dt;
      if (car.emoteTimer <= 0) car.emote = null;
    }
    if (car.boostPadTimer > 0) car.boostPadTimer -= dt;
    if (car.spinTimer > 0) car.spinTimer -= dt;
    if (car.bumpCooldown > 0) car.bumpCooldown -= dt;
    if (car.rampCooldown > 0) car.rampCooldown -= dt;

    const ctrl =
      car.isBot || car.finished
        ? computeBotControl(car, state)
        : inputs[car.id] || { throttle: 0, steer: 0, nitro: false };

    updateSingleCar(car, ctrl, allRoads, state, dt, callbacks);
  }

  // Car-vs-Car Collisions
  for (let i = 0; i < state.racers.length; i++) {
    for (let j = i + 1; j < state.racers.length; j++) {
      const a = state.racers[i];
      const b = state.racers[j];
      if (Math.abs(a.z - b.z) > 18) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const minD = a.r + b.r;
      if (d > 0 && d < minD) {
        const nx = dx / d;
        const ny = dy / d;
        const overlap = (minD - d) * 0.5;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const relVx = a.vx - b.vx;
        const relVy = a.vy - b.vy;
        const closing = relVx * nx + relVy * ny;
        if (closing > 0) {
          const imp = Math.max(85, closing * 0.85);
          a.vx -= nx * imp;
          a.vy -= ny * imp;
          b.vx += nx * imp;
          b.vy += ny * imp;
          if (imp > 150) {
            spawnSparks(state.particles, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5, '#fde047', 7);
          }
        }
      }
    }
  }

  for (const ob of state.map.obstacles) {
    if (ob.vx || ob.vy) {
      ob.x += (ob.vx || 0) * dt;
      ob.y += (ob.vy || 0) * dt;
      ob.vx *= 0.91;
      ob.vy *= 0.91;
      if (Math.hypot(ob.vx, ob.vy) < 8) {
        ob.vx = 0;
        ob.vy = 0;
      }
    }
  }

  updateRankings(state);
  updateParticlesAndSkids(state, dt);
}

function updateSingleCar(car, ctrl, allRoads, state, dt, callbacks) {
  const spec = getCarSpec(car.carId);
  const onRoad = isPointOnAnyRoad(car.x, car.y, allRoads, 12);

  let inMud = false;
  if (car.z <= 2) {
    for (const ob of state.map.obstacles) {
      if (ob.kind === 'mud' && Math.hypot(car.x - ob.x, car.y - ob.y) < 44) {
        inMud = true;
        break;
      }
    }
  }

  let usingNitro = false;
  if (ctrl.nitro && car.nitro > 4 && car.spinTimer <= 0) {
    usingNitro = true;
    car.nitro = Math.max(0, car.nitro - dt * 36);
    if (!car.nitroActive) {
      car.nitroActive = true;
      if (!car.isBot) callbacks.onNitro(car);
    }
  } else {
    car.nitroActive = false;
    car.nitro = Math.min(100, car.nitro + dt * 7.5);
  }

  const terrainMult = car.z > 2 ? 1.06 : inMud ? (spec.offroad >= 0.98 ? 0.92 : 0.54) : onRoad ? 1.0 : spec.offroad;
  const boostMult = (car.boostPadTimer > 0 ? 1.46 : 1.0) * (usingNitro ? 1.32 : 1.0);
  const maxSpd = spec.speed * terrainMult * boostMult;

  if (car.spinTimer > 0) {
    car.angle += 11.5 * dt;
  } else {
    const speed = Math.hypot(car.vx, car.vy);
    const steerAuthority = speed > 30 ? Math.min(1, speed / 135) : Math.abs(ctrl.throttle) > 0.1 ? 0.68 : 0;
    const reverseFlip = ctrl.throttle < -0.1 && speed < 140 ? -1 : 1;
    car.angle += ctrl.steer * 3.35 * steerAuthority * reverseFlip * dt;
  }

  const fwdX = Math.cos(car.angle);
  const fwdY = Math.sin(car.angle);
  const rightX = -fwdY;
  const rightY = fwdX;

  if (car.spinTimer <= 0 && Math.abs(ctrl.throttle) > 0.05) {
    const thrust = ctrl.throttle > 0 ? spec.accel * boostMult : spec.accel * 0.55;
    car.vx += fwdX * ctrl.throttle * thrust * dt;
    car.vy += fwdY * ctrl.throttle * thrust * dt;
  } else if (car.boostPadTimer > 0) {
    car.vx += fwdX * spec.accel * 1.25 * dt;
    car.vy += fwdY * spec.accel * 1.25 * dt;
  }

  let fwdSpeed = car.vx * fwdX + car.vy * fwdY;
  let latSpeed = car.vx * rightX + car.vy * rightY;

  const gripFactor = car.z > 2 ? 0.985 : onRoad ? spec.grip : spec.grip * 0.88;
  latSpeed *= Math.pow(1 - gripFactor, dt * 8.5);

  if (fwdSpeed > maxSpd) {
    fwdSpeed = lerp(fwdSpeed, maxSpd, Math.min(1, dt * 6));
  } else if (fwdSpeed < -maxSpd * 0.45) {
    fwdSpeed = -maxSpd * 0.45;
  }
  if (Math.abs(ctrl.throttle) < 0.05 && car.boostPadTimer <= 0) {
    fwdSpeed *= Math.pow(0.28, dt);
  }
  if (!onRoad && car.z <= 2 && spec.offroad < 0.95) {
    fwdSpeed *= Math.pow(0.76, dt);
  }

  car.vx = fwdX * fwdSpeed + rightX * latSpeed;
  car.vy = fwdY * fwdSpeed + rightY * latSpeed;

  car.drifting = car.z <= 2 && Math.abs(latSpeed) > 80 && Math.abs(fwdSpeed) > 165;
  if (car.drifting) {
    car.nitro = Math.min(100, car.nitro + dt * 18);
    if (state.skids.length > 260) state.skids.shift();
    state.skids.push({ x: car.x - fwdX * 12, y: car.y - fwdY * 12, angle: car.angle, life: 3.2 });
  }

  if (usingNitro || car.boostPadTimer > 0) {
    state.particles.push({
      x: car.x - fwdX * 20,
      y: car.y - fwdY * 20,
      vx: -fwdX * 110 + (Math.random() - 0.5) * 35,
      vy: -fwdY * 110 + (Math.random() - 0.5) * 35,
      r: 4.5 + Math.random() * 3,
      color: car.boostPadTimer > 0 ? '#38bdf8' : '#fb923c',
      life: 0.19,
      maxLife: 0.19
    });
  }

  car.x = clamp(car.x + car.vx * dt, 70, MAP_W - 70);
  car.y = clamp(car.y + car.vy * dt, 70, MAP_H - 70);

  if (car.z > 0 || car.vz !== 0) {
    car.z += car.vz * dt;
    car.vz -= 980 * dt;
    if (car.z <= 0) {
      car.z = 0;
      car.vz = 0;
      car.nitro = Math.min(100, car.nitro + 20);
      if (!car.isBot) callbacks.onLand(car);
      spawnSparks(state.particles, car.x, car.y, '#ffffff', 8);
    }
  }

  // Real OpenStreetMap Polygon Building Collisions!
  // Never block a car that is actively on an OSM road segment; collide cleanly when off-road!
  const nowOnRoad = isPointOnAnyRoad(car.x, car.y, allRoads, 4);
  if (car.z < 24 && !nowOnRoad) {
    for (const b of state.map.buildings) {
      // Fast AABB broadphase
      if (
        car.x + car.r < b.x ||
        car.x - car.r > b.x + b.w ||
        car.y + car.r < b.y ||
        car.y - car.r > b.y + b.h
      ) {
        continue;
      }

      if (b.poly && b.poly.length >= 3) {
        // Precise polygon edge push-out
        for (let i = 0; i < b.poly.length; i++) {
          const pA = b.poly[i];
          const pB = b.poly[(i + 1) % b.poly.length];
          const cp = closestPtOnSeg(car.x, car.y, pA.x, pA.y, pB.x, pB.y);
          const dx = car.x - cp.x;
          const dy = car.y - cp.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < car.r * car.r && dSq > 0.0001) {
            const d = Math.sqrt(dSq);
            const nx = dx / d;
            const ny = dy / d;
            car.x += nx * (car.r - d);
            car.y += ny * (car.r - d);
            const vn = car.vx * nx + car.vy * ny;
            if (vn < 0) {
              car.vx -= 1.4 * vn * nx;
              car.vy -= 1.4 * vn * ny;
            }
          }
        }
      } else {
        const cx = clamp(car.x, b.x, b.x + b.w);
        const cy = clamp(car.y, b.y, b.y + b.h);
        const dx = car.x - cx;
        const dy = car.y - cy;
        const dSq = dx * dx + dy * dy;
        if (dSq < car.r * car.r && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const ny = dy / d;
          car.x += nx * (car.r - d);
          car.y += ny * (car.r - d);
          const vn = car.vx * nx + car.vy * ny;
          if (vn < 0) {
            car.vx -= 1.4 * vn * nx;
            car.vy -= 1.4 * vn * ny;
          }
        }
      }
    }
  }

  // Street Obstacles
  if (car.z <= 4) {
    for (const ob of state.map.obstacles) {
      if (ob.taken) continue;
      const d = Math.hypot(car.x - ob.x, car.y - ob.y);

      if (ob.kind === 'boost' && d < 40) {
        if (car.boostPadTimer <= 0.1 && !car.isBot) callbacks.onBoostPad(car);
        car.boostPadTimer = 1.1;
      } else if (ob.kind === 'ramp' && d < 38 && car.rampCooldown <= 0) {
        car.rampCooldown = 0.65;
        car.vz = 420;
        car.z = 5;
        car.vx += fwdX * 145;
        car.vy += fwdY * 145;
        if (!car.isBot) callbacks.onRampJump(car);
        spawnSparks(state.particles, ob.x, ob.y, '#facc15', 12);
      } else if (ob.kind === 'bumper' && d < car.r + 22 && car.bumpCooldown <= 0) {
        car.bumpCooldown = 0.22;
        const nx = (car.x - ob.x) / (d || 1);
        const ny = (car.y - ob.y) / (d || 1);
        car.vx = nx * 440;
        car.vy = ny * 440;
        state.shake = Math.max(state.shake, car.isBot ? 0 : 0.4);
        spawnSparks(state.particles, ob.x, ob.y, '#f43f5e', 14);
        if (!car.isBot) callbacks.onBumper(car);
      } else if (ob.kind === 'oil' && d < 34 && car.spinTimer <= 0 && car.boostPadTimer <= 0) {
        car.spinTimer = 0.58;
        car.vx *= 0.72;
        car.vy *= 0.72;
        if (!car.isBot) callbacks.onOil(car);
      } else if (ob.kind === 'cone' && d < car.r + 13) {
        ob.vx = car.vx * 1.35 + (Math.random() - 0.5) * 140;
        ob.vy = car.vy * 1.35 + (Math.random() - 0.5) * 140;
      } else if (ob.kind === 'coin' && d < car.r + 20 && !car.isBot) {
        ob.taken = true;
        car.nitro = Math.min(100, car.nitro + 22);
        spawnSparks(state.particles, ob.x, ob.y, '#fde047', 10);
        callbacks.onCoin(car);
      }
    }
  }

  // Checkpoints & Finish Arch
  if (state.mode === 'race' && !car.finished) {
    const target = getRacerTargetPoint(car, state.map);
    const hitRadius = car.nextCp < state.map.checkpoints.length ? 82 : 90;
    if (Math.hypot(car.x - target.x, car.y - target.y) < hitRadius) {
      car.aiWaypoints = [];
      if (car.nextCp < state.map.checkpoints.length) {
        car.nextCp++;
        if (!car.isBot) callbacks.onCheckpoint(car);
        spawnSparks(state.particles, target.x, target.y, '#38bdf8', 14);
      } else {
        if (car.lap < state.map.laps) {
          car.lap++;
          car.nextCp = 0;
          if (!car.isBot) callbacks.onLap(car);
          spawnSparks(state.particles, target.x, target.y, '#4ade80', 20);
        } else {
          car.finished = true;
          car.finishTime = state.raceTimer;
          state.finishOrder.push(car);
          callbacks.onRacerFinish(car, state.finishOrder.length);
        }
      }
    }
  }
}

// Smart AI Racer that follows Real OpenStreetMap Street Intersections!
function computeBotControl(bot, state) {
  if (bot.finished) return { throttle: 0.25, steer: 0.2, nitro: false };

  const goal = getRacerTargetPoint(bot, state.map);
  const key = `${bot.lap}:${bot.nextCp}:${Math.round(goal.x)},${Math.round(goal.y)}`;

  if (bot.aiTargetKey !== key) {
    bot.aiTargetKey = key;
    bot.aiWaypoints = state.map.osmGraph
      ? findOsmStreetPath(state.map.osmGraph, bot.x, bot.y, goal.x, goal.y)
      : [];
  }

  // Advance along intermediate street waypoints
  while (bot.aiWaypoints.length > 0) {
    const wp = bot.aiWaypoints[0];
    if (Math.hypot(wp.x - bot.x, wp.y - bot.y) < 75) {
      bot.aiWaypoints.shift();
    } else {
      break;
    }
  }

  const immediateTarget = bot.aiWaypoints.length > 0 ? bot.aiWaypoints[0] : goal;
  const desiredAngle =
    Math.atan2(immediateTarget.y - bot.y, immediateTarget.x - bot.x) +
    bot.aiWander * Math.sin(state.time * 1.4 + bot.id);

  let diff = normalizeAngle(desiredAngle - bot.angle);

  for (const ob of state.map.obstacles) {
    if (ob.kind === 'bumper' || ob.kind === 'oil') {
      const d = Math.hypot(ob.x - bot.x, ob.y - bot.y);
      if (d < 120) {
        const away = normalizeAngle(Math.atan2(bot.y - ob.y, bot.x - ob.x) - bot.angle);
        diff += Math.sign(away || 1) * 0.65;
      }
    }
  }

  const steer = clamp(diff * 2.3, -1, 1);
  const p1 = state.racers[0];
  let rubber = 0.94 * (bot.botSkill || 1);
  if (p1 && !p1.isBot) {
    if (bot.lap > p1.lap || (bot.lap === p1.lap && bot.nextCp > p1.nextCp)) rubber *= 0.89;
    else if (bot.lap < p1.lap) rubber *= 1.06;
  }

  const throttle = Math.abs(diff) > 1.25 ? 0.5 : Math.min(1, rubber);
  const nitro = Math.abs(diff) < 0.2 && bot.nitro > 65;

  return { throttle, steer, nitro };
}

// Fast A* Street-Graph Router over Real OpenStreetMap Nodes!
function findOsmStreetPath(osmGraph, fromX, fromY, toX, toY) {
  const { nodes, adj } = osmGraph;
  if (!nodes || !adj || adj.size === 0) return [];

  const nearestNode = (x, y) => {
    let bestId = null;
    let bestD = Infinity;
    for (const [nid, edges] of adj.entries()) {
      if (edges.length === 0) continue;
      const nd = nodes.get(nid);
      if (!nd) continue;
      const d = Math.hypot(nd.x - x, nd.y - y);
      if (d < bestD) { bestD = d; bestId = nid; }
    }
    return bestId;
  };

  const startId = nearestNode(fromX, fromY);
  const goalId = nearestNode(toX, toY);
  if (!startId || !goalId || startId === goalId) return [];

  const goalNode = nodes.get(goalId);
  const open = [startId];
  const cameFrom = new Map();
  const gScore = new Map([[startId, 0]]);
  const fScore = new Map([[startId, Math.hypot(goalNode.x - fromX, goalNode.y - fromY)]]);
  const visited = new Set();

  let steps = 0;
  while (open.length > 0 && steps++ < 450) {
    // Pick lowest fScore
    let bestIdx = 0;
    let bestF = fScore.get(open[0]) ?? Infinity;
    for (let i = 1; i < open.length; i++) {
      const f = fScore.get(open[i]) ?? Infinity;
      if (f < bestF) { bestF = f; bestIdx = i; }
    }
    const current = open.splice(bestIdx, 1)[0];
    if (current === goalId) {
      const path = [];
      let cur = current;
      while (cur && cur !== startId) {
        const nd = nodes.get(cur);
        if (nd) path.unshift({ x: nd.x, y: nd.y });
        cur = cameFrom.get(cur);
      }
      return path.slice(0, 18);
    }

    visited.add(current);
    const neighbors = adj.get(current) || [];
    for (const edge of neighbors) {
      if (visited.has(edge.to)) continue;
      const tentativeG = (gScore.get(current) ?? Infinity) + edge.dist;
      if (tentativeG < (gScore.get(edge.to) ?? Infinity)) {
        cameFrom.set(edge.to, current);
        gScore.set(edge.to, tentativeG);
        const nd = nodes.get(edge.to);
        const h = nd ? Math.hypot(goalNode.x - nd.x, goalNode.y - nd.y) : 0;
        fScore.set(edge.to, tentativeG + h);
        if (!open.includes(edge.to)) open.push(edge.to);
      }
    }
  }

  return [];
}

function closestPtOnSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return { x: x1, y: y1 };
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return { x: x1 + t * dx, y: y1 + t * dy };
}

function updateRankings(state) {
  const sorted = [...state.racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.lap !== b.lap) return b.lap - a.lap;
    if (a.nextCp !== b.nextCp) return b.nextCp - a.nextCp;
    const ta = getRacerTargetPoint(a, state.map);
    const tb = getRacerTargetPoint(b, state.map);
    return Math.hypot(a.x - ta.x, a.y - ta.y) - Math.hypot(b.x - tb.x, b.y - tb.y);
  });
  sorted.forEach((r, idx) => { r.rank = idx + 1; });
}

function updateParticlesAndSkids(state, dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.life -= dt;
    pt.x += (pt.vx || 0) * dt;
    pt.y += (pt.vy || 0) * dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.skids.length - 1; i >= 0; i--) {
    state.skids[i].life -= dt;
    if (state.skids[i].life <= 0) state.skids.splice(i, 1);
  }
}

export function spawnSparks(particles, x, y, color, count = 10) {
  if (particles.length > 260) particles.splice(0, count);
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const spd = 80 + Math.random() * 190;
    particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      r: 3 + Math.random() * 4,
      color,
      life: 0.32 + Math.random() * 0.2,
      maxLife: 0.52
    });
  }
}

function normalizeAngle(a) {
  let res = a;
  while (res > Math.PI) res -= Math.PI * 2;
  while (res < -Math.PI) res += Math.PI * 2;
  return res;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

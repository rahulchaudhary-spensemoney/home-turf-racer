// Arcade Drift Physics, 2.5D Stunt Jumps, Obstacle Collisions & Smart AI Street Racers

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
    r: 20,
    nitro: 65,            // 0..100
    nitroActive: false,
    boostPadTimer: 0,
    spinTimer: 0,
    bumpCooldown: 0,
    rampCooldown: 0,
    drifting: false,
    lap: 1,
    nextCp: 0,            // 0..checkpoints.length (checkpoints.length == finish arch!)
    finished: false,
    finishTime: 0,
    rank: id,
    emote: null,
    emoteTimer: 0,
    aiWander: (Math.random() - 0.5) * 0.24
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

  // Race 3-2-1-GO Countdown!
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

  // Update each racer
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

  // Car-vs-Car Bumping
  for (let i = 0; i < state.racers.length; i++) {
    for (let j = i + 1; j < state.racers.length; j++) {
      const a = state.racers[i];
      const b = state.racers[j];
      // Airborne cars fly right over grounded cars!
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
          const imp = Math.max(90, closing * 0.85);
          a.vx -= nx * imp;
          a.vy -= ny * imp;
          b.vx += nx * imp;
          b.vy += ny * imp;
          if (imp > 160) {
            spawnSparks(state.particles, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5, '#fde047', 7);
          }
        }
      }
    }
  }

  // Flying knocked traffic cones animation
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

  // Update Live Race Rankings (1st..4th)
  updateRankings(state);
  updateParticlesAndSkids(state, dt);
}

function updateSingleCar(car, ctrl, allRoads, state, dt, callbacks) {
  const spec = getCarSpec(car.carId);
  const onRoad = isPointOnAnyRoad(car.x, car.y, allRoads, 10);

  // Check Mud Pit slowdown (if grounded)
  let inMud = false;
  if (car.z <= 2) {
    for (const ob of state.map.obstacles) {
      if (ob.kind === 'mud' && Math.hypot(car.x - ob.x, car.y - ob.y) < 46) {
        inMud = true;
        break;
      }
    }
  }

  // Nitro consumption & boost multipliers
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
    car.nitro = Math.min(100, car.nitro + dt * 7);
  }

  const terrainMult = car.z > 2 ? 1.05 : inMud ? (spec.offroad >= 0.98 ? 0.92 : 0.54) : onRoad ? 1.0 : spec.offroad;
  const boostMult = (car.boostPadTimer > 0 ? 1.48 : 1.0) * (usingNitro ? 1.32 : 1.0);
  const maxSpd = spec.speed * terrainMult * boostMult;

  // Steering & Oil Spinout
  if (car.spinTimer > 0) {
    car.angle += 11.5 * dt;
  } else {
    const speed = Math.hypot(car.vx, car.vy);
    const steerAuthority = speed > 35 ? Math.min(1, speed / 150) : Math.abs(ctrl.throttle) > 0.1 ? 0.65 : 0;
    const reverseFlip = ctrl.throttle < -0.1 && speed < 140 ? -1 : 1;
    const turnRate = 3.25;
    car.angle += ctrl.steer * turnRate * steerAuthority * reverseFlip * dt;
  }

  const fwdX = Math.cos(car.angle);
  const fwdY = Math.sin(car.angle);
  const rightX = -fwdY;
  const rightY = fwdX;

  // Engine Thrust
  if (car.spinTimer <= 0 && Math.abs(ctrl.throttle) > 0.05) {
    const thrust = ctrl.throttle > 0 ? spec.accel * boostMult : spec.accel * 0.55;
    car.vx += fwdX * ctrl.throttle * thrust * dt;
    car.vy += fwdY * ctrl.throttle * thrust * dt;
  } else if (car.boostPadTimer > 0) {
    car.vx += fwdX * spec.accel * 1.3 * dt;
    car.vy += fwdY * spec.accel * 1.3 * dt;
  }

  // Decompose into Forward & Lateral velocity for Juicy Arcade Drift!
  let fwdSpeed = car.vx * fwdX + car.vy * fwdY;
  let latSpeed = car.vx * rightX + car.vy * rightY;

  // Lateral tire grip (airborne preserves momentum)
  const gripFactor = car.z > 2 ? 0.985 : onRoad ? spec.grip : spec.grip * 0.88;
  latSpeed *= Math.pow(1 - gripFactor, dt * 8.5);

  // Cap forward speed & apply rolling drag
  if (fwdSpeed > maxSpd) {
    fwdSpeed = lerp(fwdSpeed, maxSpd, Math.min(1, dt * 6));
  } else if (fwdSpeed < -maxSpd * 0.45) {
    fwdSpeed = -maxSpd * 0.45;
  }
  if (Math.abs(ctrl.throttle) < 0.05 && car.boostPadTimer <= 0) {
    fwdSpeed *= Math.pow(0.28, dt);
  }
  if (!onRoad && car.z <= 2 && spec.offroad < 0.95) {
    fwdSpeed *= Math.pow(0.72, dt);
  }

  car.vx = fwdX * fwdSpeed + rightX * latSpeed;
  car.vy = fwdY * fwdSpeed + rightY * latSpeed;

  // Drift detection -> Paint tire skid marks & charge free Drift Nitro!
  car.drifting = car.z <= 2 && Math.abs(latSpeed) > 85 && Math.abs(fwdSpeed) > 180;
  if (car.drifting) {
    car.nitro = Math.min(100, car.nitro + dt * 18);
    if (state.skids.length > 260) state.skids.shift();
    state.skids.push({
      x: car.x - fwdX * 14,
      y: car.y - fwdY * 14,
      angle: car.angle,
      life: 3.5
    });
    if (Math.random() < 0.45) {
      state.particles.push({
        x: car.x - fwdX * 18 + (Math.random() - 0.5) * 10,
        y: car.y - fwdY * 18 + (Math.random() - 0.5) * 10,
        vx: -car.vx * 0.1,
        vy: -car.vy * 0.1,
        r: 4 + Math.random() * 4,
        color: onRoad ? 'rgba(226,232,240,0.7)' : 'rgba(134,239,172,0.7)',
        life: 0.28,
        maxLife: 0.28
      });
    }
  }

  // Nitro / Boost Pad exhaust flame particles
  if (usingNitro || car.boostPadTimer > 0) {
    state.particles.push({
      x: car.x - fwdX * 22,
      y: car.y - fwdY * 22,
      vx: -fwdX * 120 + (Math.random() - 0.5) * 40,
      vy: -fwdY * 120 + (Math.random() - 0.5) * 40,
      r: 5 + Math.random() * 3,
      color: car.boostPadTimer > 0 ? '#38bdf8' : '#fb923c',
      life: 0.2,
      maxLife: 0.2
    });
  }

  // Integrate X, Y & 2.5D Jump Z
  car.x = clamp(car.x + car.vx * dt, 50, MAP_W - 50);
  car.y = clamp(car.y + car.vy * dt, 50, MAP_H - 50);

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

  // Building Collisions (grounded cars bounce cleanly off building blocks; high-flying stunt jumps clear low roofs!)
  if (car.z < 26) {
    for (const b of state.map.buildings) {
      const cx = clamp(car.x, b.x, b.x + b.w);
      const cy = clamp(car.y, b.y, b.y + b.h);
      const dx = car.x - cx;
      const dy = car.y - cy;
      const dSq = dx * dx + dy * dy;
      if (dSq < car.r * car.r) {
        const d = Math.sqrt(dSq) || 0.001;
        const nx = dx / d;
        const ny = dy / d;
        car.x += nx * (car.r - d);
        car.y += ny * (car.r - d);
        const vn = car.vx * nx + car.vy * ny;
        if (vn < 0) {
          car.vx -= 1.45 * vn * nx;
          car.vy -= 1.45 * vn * ny;
        }
      }
    }
  }

  // Water River hazard (if not on a road bridge & not jumping in mid-air!)
  if (car.z <= 2 && !onRoad) {
    for (const w of state.map.waters) {
      if (car.x > w.x && car.x < w.x + w.w && car.y > w.y && car.y < w.y + w.h) {
        // Splash back onto nearest dry bank!
        car.vx *= -0.6;
        car.vy *= -0.6;
        car.x -= fwdX * 36;
        car.y -= fwdY * 36;
        spawnSparks(state.particles, car.x, car.y, '#38bdf8', 12);
      }
    }
  }

  // Obstacle Interactions (when grounded)
  if (car.z <= 4) {
    for (const ob of state.map.obstacles) {
      if (ob.taken) continue;
      const d = Math.hypot(car.x - ob.x, car.y - ob.y);

      if (ob.kind === 'boost' && d < 42) {
        if (car.boostPadTimer <= 0.1 && !car.isBot) callbacks.onBoostPad(car);
        car.boostPadTimer = 1.1;
      } else if (ob.kind === 'ramp' && d < 40 && car.rampCooldown <= 0) {
        car.rampCooldown = 0.65;
        car.vz = 420;
        car.z = 5;
        car.vx += fwdX * 150;
        car.vy += fwdY * 150;
        if (!car.isBot) callbacks.onRampJump(car);
        spawnSparks(state.particles, ob.x, ob.y, '#facc15', 12);
      } else if (ob.kind === 'bumper' && d < car.r + 24 && car.bumpCooldown <= 0) {
        car.bumpCooldown = 0.22;
        const nx = (car.x - ob.x) / (d || 1);
        const ny = (car.y - ob.y) / (d || 1);
        car.vx = nx * 460;
        car.vy = ny * 460;
        state.shake = Math.max(state.shake, car.isBot ? 0 : 0.4);
        spawnSparks(state.particles, ob.x, ob.y, '#f43f5e', 14);
        if (!car.isBot) callbacks.onBumper(car);
      } else if (ob.kind === 'oil' && d < 36 && car.spinTimer <= 0 && car.boostPadTimer <= 0) {
        car.spinTimer = 0.58;
        car.vx *= 0.72;
        car.vy *= 0.72;
        if (!car.isBot) callbacks.onOil(car);
      } else if (ob.kind === 'cone' && d < car.r + 14) {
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

  // Race Checkpoints & Finish Arch Detection!
  if (state.mode === 'race' && !car.finished) {
    const target = getRacerTargetPoint(car, state.map);
    const hitRadius = car.nextCp < state.map.checkpoints.length ? 88 : 96;
    if (Math.hypot(car.x - target.x, car.y - target.y) < hitRadius) {
      if (car.nextCp < state.map.checkpoints.length) {
        car.nextCp++;
        if (!car.isBot) callbacks.onCheckpoint(car);
        spawnSparks(state.particles, target.x, target.y, '#38bdf8', 14);
      } else {
        // Crossed Finish Line!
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

function computeBotControl(bot, state) {
  if (bot.finished) return { throttle: 0.25, steer: 0.2, nitro: false };
  const target = getRacerTargetPoint(bot, state.map);
  const desiredAngle = Math.atan2(target.y - bot.y, target.x - bot.x) + bot.aiWander * Math.sin(state.time * 1.3 + bot.id);

  let diff = normalizeAngle(desiredAngle - bot.angle);

  // Dodge nearby Tire Bumpers!
  for (const ob of state.map.obstacles) {
    if (ob.kind === 'bumper' || ob.kind === 'oil') {
      const d = Math.hypot(ob.x - bot.x, ob.y - bot.y);
      if (d < 135) {
        const away = normalizeAngle(Math.atan2(bot.y - ob.y, bot.x - ob.x) - bot.angle);
        diff += Math.sign(away || 1) * 0.65;
      }
    }
  }

  const steer = clamp(diff * 2.2, -1, 1);
  // Gentle skill & rubber-band balance so races stay exciting!
  const p1 = state.racers[0];
  let rubber = 0.94 * (bot.botSkill || 1);
  if (p1 && !p1.isBot) {
    if (bot.lap > p1.lap || (bot.lap === p1.lap && bot.nextCp > p1.nextCp)) {
      rubber *= 0.9;
    } else if (bot.lap < p1.lap) {
      rubber *= 1.05;
    }
  }

  const throttle = Math.abs(diff) > 1.35 ? 0.55 : Math.min(1, rubber);
  const nitro = Math.abs(diff) < 0.22 && bot.nitro > 65;

  return { throttle, steer, nitro };
}

function updateRankings(state) {
  const sorted = [...state.racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.lap !== b.lap) return b.lap - a.lap;
    if (a.nextCp !== b.nextCp) return b.nextCp - a.nextCp;
    const ta = getRacerTargetPoint(a, state.map);
    const tb = getRacerTargetPoint(b, state.map);
    const da = Math.hypot(a.x - ta.x, a.y - ta.y);
    const db = Math.hypot(b.x - tb.x, b.y - tb.y);
    return da - db;
  });
  sorted.forEach((r, idx) => {
    r.rank = idx + 1;
  });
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

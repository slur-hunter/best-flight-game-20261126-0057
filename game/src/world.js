// Meridian Bay Air Rally — the flight model: plane physics, missions, rings, runways,
// obstacles, fuel and damage, collisions and scoring. Pure logic, no drawing, no DOM,
// so it can be stepped by the live game, by the screenshot autopilot and by tests.
import { PLANE, WORLD, MISSIONS, SCORES } from './config.js';
import { makeRng, range, clamp, wrapAngle, angleDiff } from './random.js';

export const EVENT_RING = 'ring';
export const EVENT_CHECKPOINT = 'checkpoint';
export const EVENT_LANDING = 'landing';
export const EVENT_CRASH = 'crash';
export const EVENT_COMPLETE = 'complete';
export const EVENT_POP = 'pop';
export const EVENT_TIMEUP = 'timeup';
export const EVENT_WARNING = 'warning';

/** Sea where x < coastX(y). A gentle wavy coastline running north. */
export function coastX(y) {
  return WORLD.coastBase + WORLD.coastAmp * Math.sin(y * WORLD.coastWave);
}

/** True when (x, y) is over a strip, with lateral and along-track distances. */
export function stripPosition(strip, x, y) {
  const dx = x - strip.x;
  const dy = y - strip.y;
  const along = dx * Math.sin(strip.heading) + dy * Math.cos(strip.heading);
  const lateral = dx * Math.cos(strip.heading) - dy * Math.sin(strip.heading);
  return { along, lateral, on: Math.abs(along) <= strip.length / 2 && Math.abs(lateral) <= strip.width / 2 };
}

function buildRings(rng, count, weave, storms, zBase, zAmp, zMin, zMax, span) {
  const rings = [];
  const course = span || 5600;
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0 : i / (count - 1);
    let x = -100 + weave * Math.sin(t * Math.PI * 2.2) + range(rng, -60, 60);
    const y = -300 + t * course;
    // A ring must be flyable: never underground, never inside a thunderhead.
    const z = clamp(zBase + zAmp * Math.sin(t * Math.PI * 1.3) + range(rng, -30, 30), zMin, zMax);
    for (const s of storms || []) {
      const dx = x - s.x; const dy = y - s.y;
      const d = Math.hypot(dx, dy);
      const minD = s.radius + 170;
      // Push x (only x: the ring's y is fixed by the course) far enough that the
      // full 2D distance clears the cell: |dx'| = sqrt(minD^2 - dy^2).
      if (d < minD && Math.abs(dy) < minD) {
        const need = Math.sqrt(minD * minD - dy * dy);
        x = s.x + (dx >= 0 ? need : -need);
      }
    }
    x = clamp(x, -1800, 2400);
    rings.push({ x, y, z, radius: 36, passed: false });
  }
  return rings;
}

function buildStorms(rng) {
  const spots = [
    { x: -350, y: 1200 }, { x: 750, y: 2200 },
    { x: -650, y: 3200 }, { x: 550, y: 4300 },
  ];
  return spots.map((s) => ({
    x: s.x + range(rng, -60, 60), y: s.y + range(rng, -40, 40),
    z: 460, radius: range(rng, 280, 360), flash: range(rng, 0, 3), flashOn: false,
  }));
}

function buildBalloons(rng) {
  const hues = ['#e84a5f', '#f2a541', '#4a9de8', '#7ac74f', '#b45fe8', '#e87ac0'];
  const balloons = [];
  for (let i = 0; i < 8; i += 1) {
    balloons.push({
      x: range(rng, -1400, 2600), y: range(rng, 0, 5200),
      z: range(rng, 150, 360), radius: range(rng, 14, 20),
      hue: hues[i % hues.length], drift: range(rng, 2, 6),
      nearMissed: false, popped: false, popTimer: 0,
    });
  }
  return balloons;
}

function buildBuildings(rng) {
  const buildings = [];
  let guard = 0;
  while (buildings.length < WORLD.city.buildings && guard < 600) {
    guard += 1;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * WORLD.city.radius;
    const x = WORLD.city.x + Math.cos(a) * r;
    const y = WORLD.city.y + Math.sin(a) * r * 0.8;
    // Keep the runway corridor clear.
    if (Math.abs(x - WORLD.runway.x) < 160 && y > 1900 && y < 3100) continue;
    // Keep the harbour front clear for the lighthouse view.
    if (x < coastX(y) + 90) continue;
    buildings.push({
      x, y, w: range(rng, 26, 60), d: range(rng, 26, 60),
      h: range(rng, 25, 90), lit: rng() > 0.35,
    });
  }
  return buildings;
}

function buildPeaks(rng) {
  const peaks = [];
  for (let i = 0; i < 14; i += 1) {
    peaks.push({
      x: WORLD.mountainRidgeX + range(rng, -200, 900),
      y: -1200 + i * 560 + range(rng, -120, 120),
      h: range(rng, 750, 1550), w: range(rng, 700, 1200),
    });
  }
  return peaks;
}

function buildClouds(rng) {
  const clouds = [];
  for (let i = 0; i < 22; i += 1) {
    clouds.push({
      x: range(rng, -2600, 4200), y: range(rng, -1500, 6500),
      z: range(rng, 520, 950), r: range(rng, 90, 260), shade: range(rng, 0.55, 0.95),
    });
  }
  return clouds;
}

export function missionById(id) {
  return MISSIONS.find((m) => m.id === id) || MISSIONS[0];
}

export function createWorld(seed, missionId) {
  const rng = makeRng(seed);
  const mission = missionById(missionId);
  const strips = [
    { ...WORLD.runway, name: 'MERIDIAN INTL', main: true },
    ...WORLD.islands.map((s) => ({ ...s, main: false })),
  ];
  const storms = buildStorms(rng);
  const world = {
    seed, mission, rng,
    time: 0, timeLeft: mission.timeLimit, score: 0,
    status: 'flying', // flying | landed | crashed | complete | timeup
    crashReason: '', completeNote: '',
    plane: {
      x: PLANE.startX, y: PLANE.startY, z: PLANE.startZ,
      heading: PLANE.startHeading, pitch: 0, roll: 0,
      speed: 92, throttle: 0.62, fuel: PLANE.fuelCapacity, hull: PLANE.hullMax,
      gearDown: false, onGround: false, stalled: false, inStorm: false,
    },
    rings: mission.id === 'rally' ? buildRings(rng, mission.rings, 520, storms, 170, 200, 120, 420)
      // The courier course is a tighter loop than the rally: after the last
      // checkpoint the plane still has to fly home, and a 5600 m out-and-back
      // leaves ~27 fuel for a ~25-fuel return leg — one boost, one storm clip
      // or one go-around and the courier starves on the way home. A 4200 m
      // course threads the same three near thunderheads and lands with margin.
      : mission.id === 'storm' ? buildRings(rng, mission.rings, 700, storms, 330, 170, 260, 540, 4200) : [],
    ringsHit: 0,
    strips, stripTarget: mission.id === 'islands' ? 1 : 0, // islands: first island strip
    landings: 0,
    storms,
    balloons: buildBalloons(rng),
    buildings: buildBuildings(rng),
    peaks: buildPeaks(rng),
    clouds: buildClouds(rng),
    messages: [],
    shake: 0, windGust: 0,
    bestCombo: 0,
  };
  pushMessage(world, mission.name + ' — ' + mission.blurb, 7, 'info');
  return world;
}

export function pushMessage(world, text, ttl, kind) {
  world.messages.push({ text, ttl: ttl || 4, kind: kind || 'info' });
  if (world.messages.length > 4) world.messages.shift();
}

export function nextTarget(world) {
  if (world.mission.id === 'islands') {
    return world.strips[world.stripTarget] || null;
  }
  const ring = world.rings.find((r) => !r.passed);
  if (ring) return { x: ring.x, y: ring.y, z: ring.z, ring: true, name: 'RING ' + (world.ringsHit + 1) };
  return world.strips[0];
}

function damage(world, amount, reason) {
  const p = world.plane;
  p.hull = Math.max(0, p.hull - amount);
  world.shake = Math.min(1, world.shake + 0.7);
  pushMessage(world, reason + '  HULL -' + Math.round(amount), 3, 'bad');
  if (p.hull <= 0) {
    world.status = 'crashed';
    world.crashReason = reason;
    return EVENT_CRASH;
  }
  return null;
}

function completeMission(world, note) {
  world.status = 'complete';
  world.completeNote = note;
  const bonus = Math.round(world.timeLeft) * SCORES.timeBonusPerSecond;
  world.score += SCORES.missionComplete + bonus;
  pushMessage(world, 'MISSION COMPLETE  +' + SCORES.missionComplete + '  TIME BONUS +' + bonus, 8, 'good');
  return EVENT_COMPLETE;
}

/**
 * One physics step. `input` is { bank, pitch, throttle, brake, boost } with
 * bank/pitch in [-1, 1] and throttle in [0, 1]. Returns an array of event names
 * for sound and for the caller (landing, ring, crash, ...).
 */
export function stepWorld(world, input, dt) {
  const events = [];
  const p = world.plane;
  if (world.status === 'crashed' || world.status === 'complete' || world.status === 'timeup') return events;

  world.time += dt;
  world.timeLeft -= dt;
  if (world.timeLeft <= 0) {
    world.timeLeft = 0;
    world.status = 'timeup';
    events.push(EVENT_TIMEUP);
    return events;
  }

  // Wind gusts: slow swell plus a sharper gust that also rocks the wings.
  world.windGust = Math.sin(world.time * 0.45) * 0.5 + Math.sin(world.time * 1.7) * 0.35;
  const windX = 3.5 * world.windGust;
  const windY = 2.0 * Math.sin(world.time * 0.31);

  // Throttle and speed.
  p.throttle = clamp(input.throttle, 0, 1);
  if (p.fuel <= 0) p.throttle = 0; // dead stick: glide only
  let targetSpeed = PLANE.minSpeed + (PLANE.cruiseSpeed - PLANE.minSpeed) * p.throttle;
  if (input.boost && p.fuel > 0) targetSpeed = PLANE.boostSpeed;
  if (input.brake) targetSpeed = PLANE.minSpeed * 0.7;
  p.speed += clamp(targetSpeed - p.speed, -PLANE.brakeDecel * dt, PLANE.accel * dt);
  // Diving gains speed, climbing bleeds it.
  p.speed -= Math.sin(p.pitch) * 9 * dt;
  p.speed = clamp(p.speed, 0, PLANE.boostSpeed + 12);

  // Attitude follows the stick; a stalled wing drops the nose.
  p.stalled = p.speed < PLANE.stallSpeed && !p.onGround;
  const rollTarget = clamp(input.bank, -1, 1) * PLANE.maxRoll;
  let pitchTarget = input.pitch >= 0
    ? input.pitch * PLANE.maxPitchUp
    : input.pitch * -PLANE.maxPitchDown;
  if (p.stalled) pitchTarget = Math.min(pitchTarget, -0.12);
  p.roll += clamp(rollTarget - p.roll, -PLANE.rollRate * dt, PLANE.rollRate * dt);
  p.pitch += clamp(pitchTarget - p.pitch, -PLANE.pitchRate * dt, PLANE.pitchRate * dt);

  // Storm turbulence: shake the plane and disturb the attitude.
  p.inStorm = false;
  for (const s of world.storms) {
    const dx = p.x - s.x; const dy = p.y - s.y;
    const inside = dx * dx + dy * dy < s.radius * s.radius && Math.abs(p.z - s.z) < 170;
    if (inside) {
      p.inStorm = true;
      world.shake = Math.min(1, world.shake + dt * 1.6);
      p.roll += Math.sin(world.time * 9.3) * 0.35 * dt;
      p.pitch += Math.cos(world.time * 7.7) * 0.2 * dt;
      p.hull -= 4 * dt;
      if (p.hull <= 0) {
        world.status = 'crashed'; world.crashReason = 'TORN APART INSIDE A THUNDERHEAD';
        events.push(EVENT_CRASH); return events;
      }
    }
    // Lightning flicker.
    s.flash -= dt;
    if (s.flash <= 0) { s.flash = 2 + Math.random() * 5; s.flashOn = true; }
    else if (s.flashOn && s.flash < -0.12) { s.flashOn = false; s.flash = 2 + Math.random() * 5; }
  }
  world.shake = Math.max(0, world.shake - dt * 1.4);

  // Heading turns with bank; wind pushes the plane sideways.
  const turnAuthority = clamp(p.speed / PLANE.cruiseSpeed, 0.35, 1.1);
  p.heading += PLANE.turnRate * Math.sin(p.roll) * turnAuthority * dt;
  p.heading = wrapAngle(p.heading);

  // Motion.
  const hSpeed = p.speed * Math.cos(p.pitch);
  const vs = p.speed * Math.sin(p.pitch);
  p.x += Math.sin(p.heading) * hSpeed * dt + windX * dt;
  p.y += Math.cos(p.heading) * hSpeed * dt + windY * dt;
  p.z += vs * dt;
  if (p.stalled) p.z -= (PLANE.stallSpeed - p.speed) * 0.32 * dt;

  // Leaving the map: the wind turns the nose gently home.
  if (Math.abs(p.x) > WORLD.bounds || p.y > WORLD.bounds || p.y < -2200) {
    const home = Math.atan2(600 - p.x, 1800 - p.y);
    p.heading += clamp(wrapAngle(home - p.heading), -0.5 * dt, 0.5 * dt);
    if (Math.floor(world.time * 2) !== Math.floor((world.time - dt) * 2)) {
      pushMessage(world, 'LEAVING MERIDIAN BAY — TURNING HOME', 2, 'warn');
    }
  }

  // Fuel burns with throttle; boost drinks it.
  const burn = PLANE.fuelBurnIdle + p.throttle * PLANE.fuelBurnFull + (input.boost ? PLANE.fuelBurnBoost : 0);
  p.fuel = Math.max(0, p.fuel - burn * dt);
  if (p.fuel <= 0 && !world.lowFuelWarned) {
    world.lowFuelWarned = true;
    pushMessage(world, 'FUEL EMPTY — GLIDE TO A RUNWAY', 6, 'bad');
    events.push(EVENT_WARNING);
  }

  // Balloons drift north and bob; collisions pop them.
  for (const b of world.balloons) {
    b.y += b.drift * dt;
    b.z += Math.sin(world.time * 0.8 + b.x) * 1.2 * dt;
    if (b.popped) {
      b.popTimer -= dt;
      if (b.popTimer <= 0) {
        b.popped = false; b.x = p.x + range(world.rng, -1500, 1500); b.y = p.y + range(world.rng, 800, 2600);
        b.z = range(world.rng, 150, 360); b.nearMissed = false;
      }
      continue;
    }
    const dx = p.x - b.x; const dy = p.y - b.y; const dz = p.z - b.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < b.radius + 6 && !p.onGround) {
      b.popped = true; b.popTimer = 6;
      const ev = damage(world, 25, 'BALLOON STRIKE!');
      events.push(EVENT_POP);
      if (ev) events.push(ev);
      if (world.status === 'crashed') return events;
    } else if (d < b.radius + 55 && !b.nearMissed) {
      b.nearMissed = true;
      world.score += SCORES.nearMiss;
      pushMessage(world, 'NEAR MISS  +' + SCORES.nearMiss, 2, 'good');
    }
  }

  // Rings / checkpoints.
  const ring = world.rings.find((r) => !r.passed);
  if (ring) {
    const dx = p.x - ring.x; const dy = p.y - ring.y; const dz = p.z - ring.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < ring.radius * 0.95) {
      ring.passed = true;
      world.ringsHit += 1;
      const isCheckpoint = world.mission.id === 'storm';
      world.score += isCheckpoint ? SCORES.checkpoint : SCORES.ring;
      world.timeLeft = Math.min(world.mission.timeLimit, world.timeLeft + (isCheckpoint ? 0 : 12));
      pushMessage(world, (isCheckpoint ? 'CHECKPOINT ' : 'RING ') + world.ringsHit + '/' + world.rings.length +
        '  +' + (isCheckpoint ? SCORES.checkpoint : SCORES.ring), 3, 'good');
      events.push(isCheckpoint ? EVENT_CHECKPOINT : EVENT_RING);
      if (world.ringsHit >= world.rings.length && world.mission.id !== 'islands') {
        if (world.mission.id === 'rally') {
          events.push(completeMission(world, 'ALL 12 RINGS'));
        } else {
          pushMessage(world, 'ALL CHECKPOINTS — LAND AT MERIDIAN INTL', 6, 'info');
        }
      }
    }
  }

  // Mountains: a peak is a wall when the plane is low over the ridge.
  for (const peak of world.peaks) {
    const dx = p.x - peak.x; const dy = p.y - peak.y;
    if (Math.abs(dx) < peak.w / 2 && Math.abs(dy) < peak.w / 2 && p.z < peak.h * 0.85) {
      world.status = 'crashed';
      world.crashReason = 'FLOWN INTO THE RIDGE';
      events.push(EVENT_CRASH);
      return events;
    }
  }

  // Ground and runways.
  if (p.z <= 1.5 && !p.onGround) {
    p.z = 1.5;
    let landedStrip = null;
    for (const s of world.strips) {
      const pos = stripPosition(s, p.x, p.y);
      if (pos.on) { landedStrip = { strip: s, pos }; break; }
    }
    if (landedStrip) {
      const { strip } = landedStrip;
      const align = Math.abs(angleDiff(p.heading, strip.heading));
      const hard = vs < -8 || p.speed > 108;
      if (align < 0.4 && !hard) {
        p.onGround = true;
        p.speed = Math.min(p.speed, 55);
        p.pitch = 0; p.roll = 0;
        world.landings += 1;
        world.score += SCORES.landing;
        p.fuel = PLANE.fuelCapacity;
        p.hull = Math.min(PLANE.hullMax, p.hull + 30);
        const gearNote = p.gearDown ? '' : ' (BELLY LANDING — GEAR WAS UP!)';
        if (!p.gearDown) { const ev = damage(world, 18, 'BELLY LANDING'); if (ev) events.push(ev); }
        pushMessage(world, 'TOUCHDOWN AT ' + strip.name + '  +' + SCORES.landing + ' — REFUELLED & REPAIRED' + gearNote, 5, 'good');
        events.push(EVENT_LANDING);
        if (world.status === 'crashed') return events;
        if (world.mission.id === 'islands') {
          if (strip.main && world.stripTarget >= world.strips.length - 1 && world.landings >= 4) {
            events.push(completeMission(world, 'ALL ISLANDS + HOME'));
          } else if (!strip.main && world.strips.indexOf(strip) === world.stripTarget) {
            world.stripTarget += 1;
            pushMessage(world, 'NEXT: ' + (world.strips[world.stripTarget] ? world.strips[world.stripTarget].name : 'MERIDIAN INTL'), 5, 'info');
          }
        } else if (world.mission.id === 'storm' && strip.main && world.ringsHit >= world.rings.length) {
          events.push(completeMission(world, 'COURIER DELIVERED'));
        }
        // A completed mission keeps its status: landing on the home runway is
        // both a touchdown and the finish, and 'landed' must not overwrite it.
        if (world.status !== 'complete') world.status = 'landed';
      } else {
        world.status = 'crashed';
        world.crashReason = hard ? 'HARD IMPACT ON THE RUNWAY' : 'LANDED SIDEWAYS ACROSS THE RUNWAY';
        events.push(EVENT_CRASH);
        return events;
      }
    } else {
      world.status = 'crashed';
      world.crashReason = p.speed < 45 ? 'STALLED INTO THE GROUND' : 'FLOWN INTO THE GROUND';
      events.push(EVENT_CRASH);
      return events;
    }
  }

  // On the ground: roll, steer a little, lift off again.
  if (p.onGround) {
    p.z = 1.5;
    p.speed = Math.max(0, p.speed + (p.throttle > 0.5 ? 14 : -22) * dt);
    p.heading += clamp(input.bank, -1, 1) * 0.25 * dt * clamp(p.speed / 40, 0, 1);
    if (p.speed > 62 && input.pitch > 0.25 && p.throttle > 0.5) {
      p.onGround = false;
      world.status = 'flying';
      pushMessage(world, 'AIRBORNE', 2, 'info');
    }
  }

  // Messages age out.
  for (const m of world.messages) m.ttl -= dt;
  world.messages = world.messages.filter((m) => m.ttl > 0);
  return events;
}

export function resetWorld(world) {
  const fresh = createWorld(world.seed, world.mission.id);
  Object.keys(fresh).forEach((k) => { world[k] = fresh[k]; });
}

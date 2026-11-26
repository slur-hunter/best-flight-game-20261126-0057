// Screenshot staging: each named scene plays the real rules forward from a fresh world
// for a fixed time, steered by a simple autopilot (bank toward the next target, pitch
// toward its altitude, throttle steady), so the frame is what real play looks like and
// the same seed always gives the same frame. Nothing here draws anything by hand: the
// frame comes from the same step + render the player sees.
import { createWorld, stepWorld, nextTarget } from './world.js';
import { clamp, angleDiff } from './random.js';
import { STEP } from './config.js';

/** Steer toward the next target (ring, checkpoint or runway). */
export function autopilotInput(world, opts) {
  const p = world.plane;
  const t = (opts && opts.target) || nextTarget(world);
  let targetZ = t.z !== undefined ? t.z : 40;
  let desiredHeading = Math.atan2(t.x - p.x, t.y - p.y);
  // Storm avoidance: when the cell is close and the plane is in its altitude band,
  // steer away from the cell and down out of the band instead of at the target.
  // The trigger sits close to the cell edge: the rings are kept well clear of the
  // storms, so a wide trigger would fight the ring chase and circle forever.
  for (const s of world.storms) {
    const d = Math.hypot(p.x - s.x, p.y - s.y);
    if (d < s.radius + 60 && Math.abs(p.z - s.z) < 180) {
      desiredHeading = Math.atan2(p.x - s.x, p.y - s.y);
      targetZ = Math.min(targetZ, s.z - 230);
      break;
    }
  }
  // Runway approach: hold a ~3-degree glide slope to the touchdown point, and aim
  // past the far end of the strip so the plane never turns while still airborne.
  // A fixed low target makes the plane dive early and reach the ground hundreds of
  // metres short of the threshold; a slope target keeps descending as the plane
  // advances, so it cannot level off above the runway. The flare sink target sits
  // below ground level on purpose: a controller aiming at the touchdown height
  // itself levels off above it and never lands.
  let approachPitch = null;
  if (opts && opts.approach) {
    const td = opts.touchdown || t;
    const aim = opts.aim || t;
    desiredHeading = Math.atan2(aim.x - p.x, aim.y - p.y);
    const dist = Math.hypot(td.x - p.x, td.y - p.y);
    const desiredZ = dist > 300 ? clamp(0.05 * dist, 20, 400) : 0.5;
    const gain = dist > 300 ? 60 : 25;
    const cap = dist > 300 ? -0.35 : -0.28;
    approachPitch = clamp((desiredZ - p.z) / gain, cap, 0.3);
  }
  const err = angleDiff(desiredHeading, p.heading);
  const bank = clamp(err * 1.6, -1, 1);
  // Ease the descent when close to a runway target.
  let pitch = clamp((targetZ - p.z) / 140, -1, 1);
  if (opts && opts.target && Math.hypot(t.x - p.x, t.y - p.y) < 900) {
    pitch = clamp((Math.max(18, targetZ) - p.z) / 160, -0.6, 0.4);
  }
  if (approachPitch !== null) pitch = approachPitch;
  return {
    bank, pitch,
    throttle: (opts && opts.throttle !== undefined) ? opts.throttle : 0.72,
    brake: false,
    boost: !!(opts && opts.boost),
  };
}

function flyFor(world, seconds, opts) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    if (world.status === 'crashed' || world.status === 'complete' || world.status === 'timeup') break;
    stepWorld(world, autopilotInput(world, opts), STEP);
  }
}

/**
 * Stage a named scene and return the screen to draw over it and the best score to show.
 * cover: late Ring Rally, most rings banked, score in the thousands, next ring ahead over
 *   the harbour. rings: mid-rally beside a thunderhead. landing: final approach to
 *   Meridian Intl, gear down, runway dead ahead. storm: Storm Courier after a long
 *   boost burn, fuel low, checkpoints ahead between the cells.
 */
export function stageShot(name, seed) {
  if (name === 'landing') {
    // A real Island Hop flown to its final approach: three island landings banked,
    // then the courier lines up for Meridian Intl. The frame freezes on final —
    // gear down, runway dead ahead, STOPS 3/3 on the board — a state real play
    // reaches, flown here by the same line-following pilot that verified the
    // landings (all three islands first attempt, seed 9).
    const world = createWorld(seed, 'islands');
    const p = world.plane;
    const clampLocal = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const angleDiffLocal = (a, b) => {
      let d = a - b;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    };
    const stepTo = (target, z, throttle, maxSec, stopFn, inputFn) => {
      for (let i = 0; i < maxSec / STEP; i += 1) {
        if (world.status !== 'flying') return world.status;
        const input = inputFn ? inputFn() : autopilotInput(world, { target: { x: target.x, y: target.y, z }, throttle });
        stepWorld(world, input, STEP);
        if (stopFn && stopFn()) return 'reached';
      }
      return 'timeout';
    };
    const approachInput = (strip, throttle) => {
      const hx = Math.sin(strip.heading); const hy = Math.cos(strip.heading);
      const rx = Math.cos(strip.heading); const ry = -Math.sin(strip.heading);
      const dx = p.x - strip.x; const dy = p.y - strip.y;
      const along = dx * hx + dy * hy;
      const lat = dx * rx + dy * ry;
      const aimAlong = clampLocal(along + 350, -240, 100);
      const tx = strip.x + hx * aimAlong - rx * lat * 0.8;
      const ty = strip.y + hy * aimAlong - ry * lat * 0.8;
      const err = angleDiffLocal(Math.atan2(tx - p.x, ty - p.y), p.heading);
      const distAhead = Math.max(0, -180 - along);
      let pitch;
      if (distAhead > 150) {
        pitch = clampLocal((clampLocal(0.05 * distAhead, 8, 300) - p.z) / 60, -0.35, 0.3);
      } else {
        pitch = clampLocal((0.5 - p.z) / 25, -0.28, 0.3);
      }
      return { bank: clampLocal(err * 1.8, -1, 1), pitch, throttle, brake: false, boost: false };
    };
    const landOn = (strip) => {
      const hx = Math.sin(strip.heading); const hy = Math.cos(strip.heading);
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const lx = strip.x - hx * 1100; const ly = strip.y - hy * 1100;
        stepTo({ x: lx, y: ly }, 130, 0.55, 60, () => Math.hypot(p.x - lx, p.y - ly) < 200);
        p.gearDown = true;
        let res = 'timeout';
        for (let i = 0; i < 40 / STEP; i += 1) {
          if (world.status !== 'flying') { res = world.status; break; }
          stepWorld(world, approachInput(strip, 0.3), STEP);
          if (world.status === 'landed') { res = 'landed'; break; }
        }
        if (res === 'landed' || world.status !== 'flying') return res;
        for (let i = 0; i < 6 / STEP && world.status === 'flying'; i += 1) {
          stepWorld(world, { bank: 0, pitch: 0.8, throttle: 0.8, brake: false, boost: false }, STEP);
        }
      }
      return 'timeout';
    };
    const takeoff = () => {
      for (let i = 0; i < 30 / STEP && world.status === 'landed'; i += 1) {
        stepWorld(world, { bank: 0, pitch: 0.8, throttle: 0.9, brake: false, boost: false }, STEP);
      }
    };
    for (let k = 0; k < 3; k += 1) {
      landOn(world.strips[world.stripTarget]);
      if (world.status !== 'landed' && world.status !== 'flying') break;
      if (k < 2) takeoff();
    }
    // Wheels up again after the third island: home is the last leg.
    if (world.status === 'landed') takeoff();
    // Final approach home: freeze only once the plane is actually on final —
    // wings level, lined up on the centreline, gliding down to the threshold.
    // Freezing mid-turn would show a banked plane and read as a turn, not a landing.
    const home = world.strips[0];
    const hx = Math.sin(home.heading); const hy = Math.cos(home.heading);
    const lx = home.x - hx * 1100; const ly = home.y - hy * 1100;
    stepTo({ x: lx, y: ly }, 130, 0.55, 75, () => Math.hypot(p.x - lx, p.y - ly) < 200);
    p.gearDown = true;
    const onFinal = () => {
      // Freeze on final with the runway still ahead of the plane, not under it:
      // measure from the threshold, not the strip centre, so the strip fills
      // the lower half of the frame instead of hiding beneath the camera.
      const dx = p.x - 1200; const dy = p.y - 2050;
      const lat = dx * Math.cos(home.heading) - dy * Math.sin(home.heading);
      const distTh = Math.hypot(dx, dy);
      return distTh < 800 && distTh > 300 && p.z < 100 && Math.abs(lat) < 100
        && Math.abs(angleDiffLocal(p.heading, home.heading)) < 0.2
        && Math.abs(p.roll) < 0.15;
    };
    // Settle first: hold at least 70 m until the wings are level on the
    // centreline. The plane arrives at the line-up point mid-turn; without the
    // hold it is still banking when the glide slope puts it on the ground.
    const settleInput = () => {
      const input = approachInput(home, 0.3);
      if (p.z < 70 && (Math.abs(angleDiffLocal(p.heading, home.heading)) > 0.2
        || Math.abs(p.roll) > 0.2)) input.pitch = 0.4;
      return input;
    };
    for (let i = 0; i < 75 / STEP && world.status === 'flying' && !onFinal(); i += 1) {
      stepWorld(world, settleInput(), STEP);
    }
    return { world, screen: 'play', best: 0 };
  }
  if (name === 'storm') {
    const world = createWorld(seed, 'storm');
    // A long boost burn is how a real courier run gets the fuel light on — but
    // not so long the tanks hit zero: an empty tank glides, banks, and the
    // frame fills with overlapping warnings instead of the storm.
    flyFor(world, 26, { boost: true, throttle: 0.9 });
    flyFor(world, 18, { throttle: 0.7 });
    // Then thread toward a cell the plane is already flying at: pick the cell
    // 500-2000 m away whose bearing is closest to the current heading, so the
    // freeze catches level flight instead of a hard turn. The approach flies
    // below the cell's altitude band (z 460, band |dz| < 180), so the avoidance
    // never fights the approach.
    let near = null;
    for (const s of world.storms) {
      const d = Math.hypot(s.x - world.plane.x, s.y - world.plane.y);
      if (d < 500 || d > 2000) continue;
      const bearing = Math.atan2(s.x - world.plane.x, s.y - world.plane.y);
      const score = Math.abs(angleDiff(bearing, world.plane.heading)) + d / 4000;
      if (!near || score < near.score) near = { s, d, score };
    }
    if (!near) {
      for (const s of world.storms) {
        const d = Math.hypot(s.x - world.plane.x, s.y - world.plane.y);
        if (!near || d < near.d) near = { s, d };
      }
    }
    if (near) {
      const tgt = { x: near.s.x, y: near.s.y, z: 100 };
      for (let i = 0; i < 12 / STEP && world.status === 'flying'; i += 1) {
        stepWorld(world, autopilotInput(world, { target: tgt, throttle: 0.7 }), STEP);
        const d = Math.hypot(near.s.x - world.plane.x, near.s.y - world.plane.y);
        const err = Math.abs(angleDiff(Math.atan2(near.s.x - world.plane.x, near.s.y - world.plane.y), world.plane.heading));
        if (d < 900 && err < 0.2 && Math.abs(world.plane.roll) < 0.15) break;
      }
    }
    return { world, screen: 'play', best: 0 };
  }
  if (name === 'rings') {
    const world = createWorld(seed, 'rally');
    flyFor(world, 36, { throttle: 0.72 });
    return { world, screen: 'play', best: 0 };
  }
  // cover: fly the rally and freeze on a clean moment — late in the course, the
  // next ring a few hundred metres ahead, the plane nearly level and pointed at
  // it. A fixed timestamp freezes mid-turn half the time (banked horizon, ring
  // off-frame), so the freeze waits for alignment instead.
  const world = createWorld(seed, 'rally');
  const p = world.plane;
  const goodMoment = () => {
    if (world.ringsHit < 10) return false;
    const tgt = nextTarget(world);
    const err = Math.abs(angleDiff(Math.atan2(tgt.x - p.x, tgt.y - p.y), p.heading));
    const dist = Math.hypot(tgt.x - p.x, tgt.y - p.y);
    return err < 0.15 && Math.abs(p.roll) < 0.15 && dist > 300 && dist < 700;
  };
  for (let i = 0; i < 95 / STEP && world.status === 'flying' && !goodMoment(); i += 1) {
    stepWorld(world, autopilotInput(world, { throttle: 0.74 }), STEP);
  }
  return { world, screen: 'play', best: 0 };
}

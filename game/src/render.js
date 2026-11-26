// Meridian Bay Air Rally — everything the eye sees: a small 3D projector, the sky and
// terrain of Meridian Bay, the rally plane in chase view, and the lit HUD. No DOM HUD:
// every instrument is drawn on the canvas, so the screenshots show the whole game.
import { VIEW, WORLD, COLORS, MISSIONS } from './config.js';
import { clamp, lerp, wrapAngle, headingName } from './random.js';
import { coastX as coastFn, stripPosition } from './world.js';

const TAU = Math.PI * 2;

function hash2(ix, iy) {
  const s = Math.sin(ix * 12.9898 + iy * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Camera basis from the plane: forward, right and up, rolled with the wings. */
export function makeCamera(plane) {
  const h = plane.heading; const p = plane.pitch; const r = plane.roll;
  const cp = Math.cos(p); const sp = Math.sin(p);
  const fwd = { x: Math.sin(h) * cp, y: Math.cos(h) * cp, z: sp };
  const r0 = { x: Math.cos(h), y: -Math.sin(h), z: 0 };
  const u0 = { x: -Math.sin(h) * sp, y: -Math.cos(h) * sp, z: cp };
  const cr = Math.cos(r); const sr = Math.sin(r);
  const right = {
    x: r0.x * cr + u0.x * sr, y: r0.y * cr + u0.y * sr, z: r0.z * cr + u0.z * sr,
  };
  const up = {
    x: u0.x * cr - r0.x * sr, y: u0.y * cr - r0.y * sr, z: u0.z * cr - r0.z * sr,
  };
  const pos = {
    x: plane.x - fwd.x * 16 + up.x * 4.5,
    y: plane.y - fwd.y * 16 + up.y * 4.5,
    z: Math.max(3, plane.z - fwd.z * 16 + up.z * 4.5),
  };
  const focal = (VIEW.height / 2) / Math.tan((VIEW.fovDeg * Math.PI / 180) / 2);
  return { pos, fwd, right, up, focal };
}

/** Project a world point to screen space; null when behind the camera. */
export function project(cam, x, y, z) {
  const dx = x - cam.pos.x; const dy = y - cam.pos.y; const dz = z - cam.pos.z;
  const cx = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
  const cy = dx * cam.fwd.x + dy * cam.fwd.y + dz * cam.fwd.z;
  const cz = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
  if (cy < 2) return null;
  const s = cam.focal / cy;
  return { x: VIEW.width / 2 + cx * s, y: VIEW.height / 2 - cz * s, depth: cy, scale: s };
}

function groundColor(cx, cy, ix, iy, strips) {
  if (cx < coastFn(cy)) {
    const offshore = coastFn(cy) - cx;
    return offshore < 260 ? '#2a8fb5' : offshore < 900 ? '#14688f' : '#0d4d78';
  }
  for (const s of strips) {
    const pos = stripPosition(s, cx, cy);
    if (pos.on) return '#33363e';
  }
  const dc = Math.hypot(cx - WORLD.city.x, cy - WORLD.city.y);
  if (dc < WORLD.city.radius) return (ix + iy) % 2 === 0 ? '#7d7a6c' : '#86837a';
  if (cx > 3900) return '#5c6a50';
  const h = hash2(ix, iy);
  return h < 0.45 ? '#46793e' : h < 0.7 ? '#527e42' : h < 0.85 ? '#7d8a4a' : '#8a7a4e';
}

function drawSky(ctx, plane, cam) {
  const g = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  g.addColorStop(0, COLORS.skyTop);
  g.addColorStop(0.45, COLORS.skyMid);
  g.addColorStop(0.62, COLORS.skyHorizon);
  g.addColorStop(1, '#c9b18a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // Sun, placed by heading so it stays put as the plane turns.
  const sunAngle = wrapAngle(2.4 - plane.heading);
  const sunX = VIEW.width / 2 + Math.sin(sunAngle) * VIEW.width * 0.42;
  const sunY = VIEW.height * 0.2 - Math.sin(plane.pitch) * 120;
  const sg = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 130);
  sg.addColorStop(0, 'rgba(255,244,200,0.95)');
  sg.addColorStop(0.25, 'rgba(255,214,120,0.55)');
  sg.addColorStop(1, 'rgba(255,214,120,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(sunX, sunY, 22, 0, TAU); ctx.fill();
}

function drawGround(ctx, world, cam) {
  const plane = world.plane;
  // Horizon line: where the flat earth meets the sky for this pitch and roll.
  const horizonY = VIEW.height / 2 + Math.tan(plane.pitch) * cam.focal;
  const slope = Math.tan(plane.roll);
  const yAt = (x) => horizonY + slope * (x - VIEW.width / 2);
  const g = ctx.createLinearGradient(0, Math.max(0, horizonY), 0, VIEW.height);
  g.addColorStop(0, '#8a9a6a');
  g.addColorStop(0.5, '#4c7a40');
  g.addColorStop(1, '#2c4a26');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-20, yAt(-20)); ctx.lineTo(VIEW.width + 20, yAt(VIEW.width + 20));
  ctx.lineTo(VIEW.width + 20, VIEW.height + 20); ctx.lineTo(-20, VIEW.height + 20);
  ctx.closePath(); ctx.fill();

  // Terrain mesh: world-space quads coloured by what is really there, so the
  // coastline, the city, the runway and the fields are all in the right place.
  const quads = [];
  const rows = [];
  for (let dy = -150; dy <= 6600; dy += dy < 600 ? 150 : 300) rows.push(dy);
  for (let ri = 0; ri < rows.length - 1; ri += 1) {
    const y0 = plane.y + rows[ri]; const y1 = plane.y + rows[ri + 1];
    for (let x = -3600; x < 6000; x += 300) {
      const cx = x + 150; const cy = (y0 + y1) / 2;
      const d = Math.hypot(cx - cam.pos.x, cy - cam.pos.y);
      quads.push({ x, y0, y1, d, color: groundColor(cx, cy, Math.round(x / 300), ri, world.strips) });
    }
  }
  quads.sort((a, b) => b.d - a.d);
  for (const q of quads) {
    const p1 = project(cam, q.x, q.y0, 0); const p2 = project(cam, q.x + 300, q.y0, 0);
    const p3 = project(cam, q.x + 300, q.y1, 0); const p4 = project(cam, q.x, q.y1, 0);
    if (!p1 || !p2 || !p3 || !p4) continue;
    ctx.fillStyle = q.color;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
    ctx.closePath(); ctx.fill();
  }
}

function drawRunway(ctx, world, cam, strip) {
  const hd = strip.heading;
  const fx = Math.sin(hd); const fy = Math.cos(hd);
  const rx = Math.cos(hd); const ry = -Math.sin(hd);
  const L = strip.length / 2; const Wd = strip.width / 2;
  // Near-plane clip: a corner behind the camera must not kill the whole strip.
  // On final approach the near corners sit behind the chase camera, so clip the
  // quad against the near plane instead of dropping it: the intersection points
  // are where the strip meets the bottom of the frame, and the far end stays put.
  const depthOf = (p) => (p.x - cam.pos.x) * cam.fwd.x + (p.y - cam.pos.y) * cam.fwd.y + (p.z - cam.pos.z) * cam.fwd.z;
  const clipNear = (pts) => {
    // Clip against cy >= 2.5, a hair in front of project()'s cy < 2 cutoff, so
    // the intersection points survive the projection with margin.
    const res = [];
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i]; const b = pts[(i + 1) % pts.length];
      const ca = depthOf(a); const cb = depthOf(b);
      const aIn = ca >= 2.5; const bIn = cb >= 2.5;
      if (aIn) res.push(a);
      if (aIn !== bIn) {
        const t = (2.5 - ca) / (cb - ca);
        res.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
      }
    }
    return res;
  };
  const corner = (a, b) => ({ x: strip.x + fx * a + rx * b, y: strip.y + fy * a + ry * b, z: 1 });
  const clipped = clipNear([corner(-L, -Wd), corner(L, -Wd), corner(L, Wd), corner(-L, Wd)]);
  if (clipped.length < 3) return;
  const pts = clipped.map((p) => project(cam, p.x, p.y, p.z));
  if (pts.some((p) => !p)) return;
  ctx.fillStyle = COLORS.runway;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath(); ctx.fill();
  // Centreline dashes and threshold bars. Each dash is clipped the same way, so
  // a dash straddling the near plane draws up to the bottom of the frame.
  ctx.fillStyle = COLORS.runwayMark;
  for (let a = -L + 60; a < L - 40; a += 90) {
    const dpts = clipNear([corner(a, -2), corner(a + 45, -2), corner(a + 45, 2), corner(a, 2)])
      .map((p) => project(cam, p.x, p.y, p.z));
    if (dpts.length < 3 || dpts.some((p) => !p)) continue;
    ctx.beginPath();
    ctx.moveTo(dpts[0].x, dpts[0].y);
    for (let i = 1; i < dpts.length; i += 1) ctx.lineTo(dpts[i].x, dpts[i].y);
    ctx.closePath(); ctx.fill();
  }
  const label = project(cam, strip.x, strip.y, 4);
  if (label && label.depth < 2600) {
    ctx.fillStyle = 'rgba(242,242,232,0.9)';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(strip.name, label.x, label.y - 8);
  }
}

function drawPeaks(ctx, world, cam) {
  for (const peak of world.peaks) {
    const base = project(cam, peak.x, peak.y, 0);
    const apex = project(cam, peak.x, peak.y, peak.h);
    const left = project(cam, peak.x - peak.w / 2, peak.y, 0);
    const right = project(cam, peak.x + peak.w / 2, peak.y, 0);
    if (!base || !apex || !left || !right) continue;
    const haze = clamp(1 - base.depth / 9000, 0.25, 0.9);
    ctx.fillStyle = `rgba(88,104,148,${haze})`;
    ctx.beginPath();
    ctx.moveTo(left.x, left.y); ctx.lineTo(apex.x, apex.y); ctx.lineTo(right.x, right.y);
    ctx.closePath(); ctx.fill();
    // Snow cap.
    const capY = apex.y + (base.y - apex.y) * 0.28;
    const capLx = apex.x + (left.x - apex.x) * 0.28;
    const capRx = apex.x + (right.x - apex.x) * 0.28;
    ctx.fillStyle = `rgba(240,244,250,${haze * 0.9})`;
    ctx.beginPath();
    ctx.moveTo(capLx, capY); ctx.lineTo(apex.x, apex.y); ctx.lineTo(capRx, capY);
    ctx.closePath(); ctx.fill();
  }
}

function drawBuildings(ctx, world, cam) {
  const list = world.buildings
    .map((b) => ({ b, d: Math.hypot(b.x - cam.pos.x, b.y - cam.pos.y) }))
    .filter((e) => e.d < 5200)
    .sort((a, b) => b.d - a.d);
  for (const { b } of list) {
    const hw = b.w / 2; const hd = b.d / 2;
    const base = [
      project(cam, b.x - hw, b.y - hd, 0), project(cam, b.x + hw, b.y - hd, 0),
      project(cam, b.x + hw, b.y + hd, 0), project(cam, b.x - hw, b.y + hd, 0),
    ];
    const top = [
      project(cam, b.x - hw, b.y - hd, b.h), project(cam, b.x + hw, b.y - hd, b.h),
      project(cam, b.x + hw, b.y + hd, b.h), project(cam, b.x - hw, b.y + hd, b.h),
    ];
    if (base.some((p) => !p) || top.some((p) => !p)) continue;
    const face = (i, j, k, l, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(i.x, i.y); ctx.lineTo(j.x, j.y); ctx.lineTo(k.x, k.y); ctx.lineTo(l.x, l.y);
      ctx.closePath(); ctx.fill();
    };
    // Roof first, then the two faces turned toward the camera.
    face(top[0], top[1], top[2], top[3], '#6a7080');
    const camSouth = cam.pos.y < b.y;
    const camEast = cam.pos.x > b.x;
    if (camSouth) face(base[2], base[3], top[3], top[2], '#7e8494');
    else face(base[0], base[1], top[1], top[0], '#6e7484');
    if (camEast) face(base[1], base[2], top[2], top[1], '#565c6c');
    else face(base[3], base[0], top[0], top[3], '#4c5262');
    // Lit windows on the near face.
    if (b.lit && top[0].depth < 2400) {
      ctx.fillStyle = COLORS.cityLit;
      const facePts = camSouth ? [base[2], base[3], top[3], top[2]] : [base[0], base[1], top[1], top[0]];
      for (let w = 0; w < 4; w += 1) {
        const u = 0.25 + w * 0.18; const v = 0.35 + (w % 2) * 0.3;
        const px = lerp(lerp(facePts[0].x, facePts[1].x, u), lerp(facePts[3].x, facePts[2].x, u), v);
        const py = lerp(lerp(facePts[0].y, facePts[1].y, u), lerp(facePts[3].y, facePts[2].y, u), v);
        ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      }
    }
  }
}

function drawLighthouse(ctx, world, cam, time) {
  const L = WORLD.lighthouse;
  // Tower as a real projected quad: 10 m wide, standing on the harbour point.
  const rx = cam.right.x; const ry = cam.right.y; const rz = cam.right.z;
  const hw = 5;
  const bL = project(cam, L.x - rx * hw, L.y - ry * hw, -rz * hw);
  const bR = project(cam, L.x + rx * hw, L.y + ry * hw, rz * hw);
  const tL = project(cam, L.x - rx * hw, L.y - ry * hw, L.height - rz * hw);
  const tR = project(cam, L.x + rx * hw, L.y + ry * hw, L.height + rz * hw);
  const top = project(cam, L.x, L.y, L.height);
  if (!bL || !bR || !tL || !tR || !top) return;
  // Red/white bands, interpolated up the tower.
  const bands = ['#e8e4da', '#c0392b', '#e8e4da', '#c0392b', '#e8e4da'];
  for (let i = 0; i < bands.length; i += 1) {
    const f0 = i / bands.length; const f1 = (i + 1) / bands.length;
    const p0 = { x: lerp(bL.x, tL.x, f0), y: lerp(bL.y, tL.y, f0) };
    const p1 = { x: lerp(bR.x, tR.x, f0), y: lerp(bR.y, tR.y, f0) };
    const p2 = { x: lerp(bR.x, tR.x, f1), y: lerp(bR.y, tR.y, f1) };
    const p3 = { x: lerp(bL.x, tL.x, f1), y: lerp(bL.y, tL.y, f1) };
    ctx.fillStyle = bands[i];
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y);
    ctx.closePath(); ctx.fill();
  }
  // Rotating beam.
  const beamAngle = time * 0.6;
  const bx = top.x + Math.cos(beamAngle) * 260;
  const by = top.y + Math.sin(beamAngle) * 40;
  const beam = ctx.createLinearGradient(top.x, top.y, bx, by);
  beam.addColorStop(0, 'rgba(255,244,180,0.35)');
  beam.addColorStop(1, 'rgba(255,244,180,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - 4);
  ctx.lineTo(bx, by - 14); ctx.lineTo(bx, by + 14); ctx.lineTo(top.x, top.y + 4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(top.x, top.y, 4, 0, TAU); ctx.fill();
}

function drawClouds(ctx, world, cam) {
  const list = world.clouds
    .map((c) => ({ c, p: project(cam, c.x, c.y, c.z) }))
    .filter((e) => e.p && e.p.depth < 9000)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { c, p } of list) {
    const r = Math.max(4, c.r * p.scale);
    ctx.fillStyle = `rgba(255,255,255,${0.35 + c.shade * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 0.32, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(p.x - r * 0.4, p.y + r * 0.06, r * 0.55, r * 0.24, 0, 0, TAU);
    ctx.fill();
  }
}

function drawRings(ctx, world, cam, time) {
  const next = world.rings.find((r) => !r.passed);
  for (const ring of world.rings) {
    const p = project(cam, ring.x, ring.y, ring.z);
    if (!p || p.depth < 8) continue;
    const rp = Math.max(3, ring.radius * p.scale);
    const isNext = ring === next;
    const color = ring.passed ? COLORS.ringDone : isNext ? COLORS.ringNext : COLORS.ringLater;
    const pulse = isNext ? 1 + Math.sin(time * 5) * 0.12 : 1;
    ctx.save();
    ctx.globalAlpha = ring.passed ? 0.35 : 0.95;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, rp * 0.09 * pulse);
    ctx.shadowColor = color; ctx.shadowBlur = isNext ? 18 : 6;
    ctx.beginPath(); ctx.arc(p.x, p.y, rp * pulse, 0, TAU); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1, rp * 0.03);
    ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.arc(p.x, p.y, rp * 0.72 * pulse, 0, TAU); ctx.stroke();
    ctx.restore();
    // A faint beam to the ground under the next ring, so its height reads.
    if (isNext) {
      const g = project(cam, ring.x, ring.y, 0);
      if (g) {
        ctx.strokeStyle = 'rgba(255,194,51,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(g.x, g.y); ctx.stroke();
      }
    }
  }
  // Off-screen beacon for the next ring.
  if (next) {
    const p = project(cam, next.x, next.y, next.z);
    const off = !p || p.x < 30 || p.x > VIEW.width - 30 || p.y < 80 || p.y > VIEW.height - 30;
    if (off) {
      let ax = p ? p.x : VIEW.width / 2;
      let ay = p ? p.y : 100;
      if (!p) {
        const d = wrapAngle(Math.atan2(next.x - world.plane.x, next.y - world.plane.y) - world.plane.heading);
        ax = VIEW.width / 2 + Math.sin(d) * 300;
        ay = 110;
      }
      ax = clamp(ax, 40, VIEW.width - 40);
      ay = clamp(ay, 90, VIEW.height - 90);
      ctx.fillStyle = COLORS.ringNext;
      ctx.beginPath();
      ctx.moveTo(ax, ay - 14); ctx.lineTo(ax + 12, ay + 8); ctx.lineTo(ax - 12, ay + 8);
      ctx.closePath(); ctx.fill();
      ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center';
      ctx.fillText('NEXT RING', ax, ay + 26);
    }
  }
}

function drawBalloons(ctx, world, cam, time) {
  const list = world.balloons
    .filter((b) => !b.popped)
    .map((b) => ({ b, p: project(cam, b.x, b.y, b.z) }))
    .filter((e) => e.p && e.p.depth > 6)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { b, p } of list) {
    const r = Math.max(3, b.radius * p.scale);
    const bob = Math.sin(time * 1.2 + b.x * 0.01) * 2;
    ctx.fillStyle = b.hue;
    ctx.beginPath(); ctx.arc(p.x, p.y + bob, r, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(p.x - r * 0.3, p.y + bob - r * 0.3, r * 0.3, 0, TAU); ctx.fill();
    ctx.fillStyle = '#6b4a2a';
    ctx.fillRect(p.x - r * 0.22, p.y + bob + r * 0.9, r * 0.44, r * 0.4);
    ctx.strokeStyle = 'rgba(60,40,20,0.8)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x - r * 0.7, p.y + bob + r * 0.5); ctx.lineTo(p.x - r * 0.2, p.y + bob + r * 0.9);
    ctx.moveTo(p.x + r * 0.7, p.y + bob + r * 0.5); ctx.lineTo(p.x + r * 0.2, p.y + bob + r * 0.9);
    ctx.stroke();
  }
}

function drawStorms(ctx, world, cam, time) {
  for (const s of world.storms) {
    const p = project(cam, s.x, s.y, s.z);
    if (!p || p.depth < 10) continue;
    const r = Math.max(8, s.radius * p.scale);
    ctx.fillStyle = 'rgba(58,63,77,0.85)';
    for (let i = 0; i < 5; i += 1) {
      const ox = (hash2(i, Math.floor(s.x)) - 0.5) * r * 1.2;
      const oy = (hash2(i + 9, Math.floor(s.y)) - 0.5) * r * 0.35;
      ctx.beginPath();
      ctx.ellipse(p.x + ox, p.y + oy, r * 0.42, r * 0.2, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(35,38,47,0.9)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.1, r * 0.5, r * 0.2, 0, 0, TAU);
    ctx.fill();
    if (s.flashOn) {
      ctx.strokeStyle = 'rgba(255,244,160,0.95)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      let lx = p.x; let ly = p.y + r * 0.15;
      ctx.moveTo(lx, ly);
      for (let i = 0; i < 4; i += 1) {
        lx += (hash2(i, Math.floor(time * 10)) - 0.5) * 26;
        ly += r * 0.22;
        ctx.lineTo(lx, ly);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,244,160,0.07)';
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    }
  }
}

function drawIslands(ctx, world, cam) {
  for (const isle of world.strips.filter((s) => !s.main)) {
    // The island as a real footprint on the water: projected rim polygons, so it
    // sits on the sea instead of floating over it as a screen-space disc.
    const rim = (radius, z) => {
      const pts = [];
      for (let i = 0; i < 14; i += 1) {
        const a = (i / 14) * TAU;
        const p = project(cam, isle.x + Math.cos(a) * radius, isle.y + Math.sin(a) * radius * 0.8, z);
        if (!p) return null;
        pts.push(p);
      }
      return pts;
    };
    const sand = rim(280, 0.5);
    if (!sand) continue;
    ctx.fillStyle = '#c9b380';
    ctx.beginPath();
    ctx.moveTo(sand[0].x, sand[0].y);
    for (const p of sand) ctx.lineTo(p.x, p.y);
    ctx.closePath(); ctx.fill();
    const green = rim(200, 1.5);
    if (!green) continue;
    ctx.fillStyle = '#4a7d40';
    ctx.beginPath();
    ctx.moveTo(green[0].x, green[0].y);
    for (const p of green) ctx.lineTo(p.x, p.y);
    ctx.closePath(); ctx.fill();
  }
}

/** The rally plane, chase view: banked with the wings, canopy lit, nav lights on. */
function drawPlane(ctx, world, time) {
  const plane = world.plane;
  const cx = VIEW.width / 2;
  const cy = VIEW.height * 0.54;
  const shakeX = world.shake * (Math.random() - 0.5) * 10;
  const shakeY = world.shake * (Math.random() - 0.5) * 8;
  ctx.save();
  ctx.translate(cx + shakeX, cy + shakeY);
  ctx.rotate(plane.roll * 0.85);
  // Contrails from the wingtips.
  const speedK = clamp(plane.speed / 160, 0, 1);
  ctx.strokeStyle = `rgba(255,255,255,${0.25 + speedK * 0.3})`;
  ctx.lineWidth = 3;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 62, 26);
    ctx.lineTo(side * 74, 120 + speedK * 60);
    ctx.stroke();
  }
  // Main wings, swept back.
  const wingGrad = ctx.createLinearGradient(-80, 0, 80, 0);
  wingGrad.addColorStop(0, '#9fb4cc'); wingGrad.addColorStop(0.5, '#d7e4f2'); wingGrad.addColorStop(1, '#9fb4cc');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-8, -6); ctx.lineTo(-86, 34); ctx.lineTo(-78, 44); ctx.lineTo(-6, 18);
  ctx.lineTo(6, 18); ctx.lineTo(78, 44); ctx.lineTo(86, 34); ctx.lineTo(8, -6);
  ctx.closePath(); ctx.fill();
  // Tailplane + fin.
  ctx.fillStyle = '#8ba3bd';
  ctx.beginPath();
  ctx.moveTo(-6, 44); ctx.lineTo(-34, 62); ctx.lineTo(-30, 68); ctx.lineTo(-4, 56);
  ctx.lineTo(4, 56); ctx.lineTo(30, 68); ctx.lineTo(34, 62); ctx.lineTo(6, 44);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a8bdd4';
  ctx.beginPath();
  ctx.moveTo(0, 34); ctx.lineTo(-7, 62); ctx.lineTo(0, 70); ctx.lineTo(7, 62);
  ctx.closePath(); ctx.fill();
  // Fuselage.
  const bodyGrad = ctx.createLinearGradient(0, -70, 0, 70);
  bodyGrad.addColorStop(0, '#e8f1fa'); bodyGrad.addColorStop(0.5, '#b9cede'); bodyGrad.addColorStop(1, '#7e97ad');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(0, -72);
  ctx.quadraticCurveTo(13, -30, 12, 10);
  ctx.quadraticCurveTo(11, 48, 6, 66);
  ctx.lineTo(-6, 66);
  ctx.quadraticCurveTo(-11, 48, -12, 10);
  ctx.quadraticCurveTo(-13, -30, 0, -72);
  ctx.closePath(); ctx.fill();
  // Cheatline + registration.
  ctx.fillStyle = '#e8632c';
  ctx.fillRect(-12, 6, 24, 4);
  // Lit canopy.
  const canGrad = ctx.createLinearGradient(0, -58, 0, -20);
  canGrad.addColorStop(0, '#bff3ff'); canGrad.addColorStop(1, '#2a7fa8');
  ctx.fillStyle = canGrad;
  ctx.beginPath();
  ctx.ellipse(0, -38, 7.5, 18, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath(); ctx.ellipse(-2.5, -46, 2.2, 6, 0, 0, TAU); ctx.fill();
  // Engine glow.
  ctx.fillStyle = '#ffb347';
  ctx.beginPath(); ctx.arc(-5, 66, 2.6, 0, TAU); ctx.arc(5, 66, 2.6, 0, TAU); ctx.fill();
  // Nav lights: red port, green starboard, white tail blinking.
  ctx.fillStyle = '#ff3b30';
  ctx.beginPath(); ctx.arc(-86, 38, 3.2, 0, TAU); ctx.fill();
  ctx.fillStyle = '#35e065';
  ctx.beginPath(); ctx.arc(86, 38, 3.2, 0, TAU); ctx.fill();
  if (Math.floor(time * 2) % 2 === 0) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 70, 3, 0, TAU); ctx.fill();
  }
  // Landing gear.
  if (plane.gearDown) {
    ctx.strokeStyle = '#3a4552'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-8, 52); ctx.lineTo(-12, 74); ctx.moveTo(8, 52); ctx.lineTo(12, 74);
    ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(-12, 76, 4, 0, TAU); ctx.arc(12, 76, 4, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(6,18,30,0.62)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(140,220,255,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w, h);
}

function drawCompass(ctx, world) {
  const cx = VIEW.width / 2; const y = 14;
  panel(ctx, cx - 190, y, 380, 34);
  ctx.save();
  ctx.beginPath(); ctx.rect(cx - 190, y, 380, 34); ctx.clip();
  const deg = ((world.plane.heading * 180) / Math.PI % 360 + 360) % 360;
  ctx.font = 'bold 13px monospace'; ctx.textAlign = 'center';
  for (let d = -90; d <= 90; d += 15) {
    const h = (Math.round(deg) + d + 360) % 360;
    const x = cx + d * 2.1;
    const major = h % 45 === 0;
    ctx.strokeStyle = '#bff3ff';
    ctx.beginPath(); ctx.moveTo(x, y + (major ? 6 : 12)); ctx.lineTo(x, y + 20); ctx.stroke();
    if (major) {
      ctx.fillStyle = '#eaf7ff';
      const label = h === 0 ? 'N' : h === 90 ? 'E' : h === 180 ? 'S' : h === 270 ? 'W' : String(h);
      ctx.fillText(label, x, y + 31);
    }
  }
  ctx.restore();
  // Centre caret + readout.
  ctx.fillStyle = '#ffc233';
  ctx.beginPath(); ctx.moveTo(cx - 7, y + 2); ctx.lineTo(cx + 7, y + 2); ctx.lineTo(cx, y + 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#eaf7ff';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(Math.round(deg) + '° ' + headingName(world.plane.heading), cx, y + 54);
  // Objective banner.
  const target = world.mission.id === 'islands'
    ? (world.strips[world.stripTarget] ? 'LAND AT ' + world.strips[world.stripTarget].name : 'LAND AT MERIDIAN INTL')
    : world.ringsHit >= world.rings.length
      ? 'LAND AT MERIDIAN INTL'
      : 'RING ' + (world.ringsHit + 1) + ' OF ' + world.rings.length;
  ctx.fillStyle = '#ffd27a';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('▸ ' + target, cx, y + 74);
}

function drawTape(ctx, x, y, h, value, step, unit, label, format) {
  panel(ctx, x - 46, y, 92, h);
  ctx.save();
  ctx.beginPath(); ctx.rect(x - 46, y, 92, h); ctx.clip();
  ctx.font = '12px monospace'; ctx.textAlign = 'right';
  const mid = y + h / 2;
  const span = Math.round(h / 34) * step;
  for (let v = Math.floor((value - span) / step) * step; v <= value + span; v += step) {
    const vy = mid - (v - value) * (34 / step);
    if (vy < y + 8 || vy > y + h - 8) continue;
    const major = v % (step * 5) === 0;
    ctx.strokeStyle = major ? '#bff3ff' : 'rgba(191,243,255,0.4)';
    ctx.beginPath(); ctx.moveTo(x + 34, vy); ctx.lineTo(x + 46, vy); ctx.stroke();
    if (major) {
      ctx.fillStyle = '#cfeeff';
      ctx.fillText(format(v), x + 28, vy + 4);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#0a2436';
  ctx.fillRect(x - 46, mid - 12, 92, 24);
  ctx.strokeStyle = '#ffc233'; ctx.strokeRect(x - 45.5, mid - 11.5, 91, 23);
  ctx.fillStyle = '#ffd27a';
  ctx.font = 'bold 15px monospace'; ctx.textAlign = 'center';
  ctx.fillText(format(value), x, mid + 5);
  ctx.fillStyle = '#9fd8ef';
  ctx.font = 'bold 11px monospace';
  ctx.fillText(label + ' ' + unit, x, y + h + 14);
}

function drawHorizon(ctx, world) {
  const cx = VIEW.width / 2; const cy = VIEW.height - 96; const r = 58;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-world.plane.roll);
  const pitchPx = clamp(world.plane.pitch, -0.6, 0.6) * 130;
  ctx.fillStyle = '#3f8fd2';
  ctx.fillRect(-r - 2, -r - 2 - pitchPx, r * 2 + 4, r + 2 + pitchPx);
  ctx.fillStyle = '#8a5a32';
  ctx.fillRect(-r - 2, pitchPx, r * 2 + 4, r + 2 - pitchPx + 2);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r, pitchPx); ctx.lineTo(r, pitchPx); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(191,243,255,0.8)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 8, cy); ctx.moveTo(cx + 8, cy); ctx.lineTo(cx + 26, cy);
  ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 4);
  ctx.stroke();
  ctx.fillStyle = '#9fd8ef';
  ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', cx, cy + r + 14);
}

function drawBars(ctx, world) {
  const x = 24; const y = VIEW.height - 118;
  panel(ctx, x - 8, y - 8, 210, 110);
  ctx.font = 'bold 11px monospace'; ctx.textAlign = 'left';
  const bar = (label, value, color, by) => {
    ctx.fillStyle = '#9fd8ef';
    ctx.fillText(label, x, by);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(x + 62, by - 9, 120, 11);
    ctx.fillStyle = color;
    ctx.fillRect(x + 62, by - 9, 120 * clamp(value, 0, 1), 11);
    ctx.fillStyle = '#eaf7ff';
    ctx.textAlign = 'right';
    ctx.fillText(Math.round(value * 100) + '%', x + 196, by);
    ctx.textAlign = 'left';
  };
  bar('THR', world.plane.throttle, '#59b7e8', y + 14);
  bar('FUEL', world.plane.fuel / 100, world.plane.fuel < 20 ? '#ff5a4a' : '#59d867', y + 38);
  bar('HULL', world.plane.hull / 100, world.plane.hull < 30 ? '#ff5a4a' : '#ffc233', y + 62);
  ctx.fillStyle = world.plane.gearDown ? '#59d867' : '#8a97a5';
  ctx.fillText('GEAR ' + (world.plane.gearDown ? 'DOWN ●' : 'UP ○'), x, y + 88);
  ctx.fillStyle = world.plane.stalled ? '#ff5a4a' : '#5a6a78';
  ctx.fillText('STALL ' + (world.plane.stalled ? '▲' : '—'), x + 110, y + 88);
}

function drawMinimap(ctx, world) {
  const w = 176; const h = 122; const x = VIEW.width - w - 20; const y = 60;
  panel(ctx, x - 6, y - 6, w + 12, h + 26);
  ctx.fillStyle = '#9fd8ef';
  ctx.font = 'bold 10px monospace'; ctx.textAlign = 'left';
  ctx.fillText('MERIDIAN BAY', x, y + h + 12);
  const sx = (wx) => x + ((wx + 2600) / 9200) * w;
  const sy = (wy) => y + ((wy + 1800) / 8600) * h;
  // Sea / land.
  ctx.fillStyle = '#0d4d78';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#3d6b38';
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let wy = -1800; wy <= 6800; wy += 400) ctx.lineTo(sx(coastFn(wy)), sy(wy));
  ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y);
  ctx.closePath(); ctx.fill();
  // Runway + islands.
  ctx.fillStyle = '#e8e4da';
  for (const s of world.strips) ctx.fillRect(sx(s.x) - 2, sy(s.y) - 8, 4, 16);
  // Storms.
  ctx.fillStyle = 'rgba(200,200,210,0.7)';
  for (const s of world.storms) {
    ctx.beginPath(); ctx.arc(sx(s.x), sy(s.y), 6, 0, TAU); ctx.fill();
  }
  // Rings.
  for (const r of world.rings) {
    ctx.fillStyle = r.passed ? '#59d867' : '#ffc233';
    ctx.beginPath(); ctx.arc(sx(r.x), sy(r.y), r.passed ? 2 : 3, 0, TAU); ctx.fill();
  }
  // Plane arrow.
  const px = sx(world.plane.x); const py = sy(world.plane.y);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(world.plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 6); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawScoreboard(ctx, world) {
  const x = 24; const y = 60;
  panel(ctx, x - 8, y - 8, 230, 108);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fd8ef';
  ctx.font = 'bold 11px monospace';
  ctx.fillText(world.mission.name, x, y + 12);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px monospace';
  ctx.fillText(String(world.score).padStart(6, '0'), x, y + 44);
  ctx.fillStyle = '#ffd27a';
  ctx.font = 'bold 14px monospace';
  const t = Math.max(0, Math.ceil(world.timeLeft));
  ctx.fillText('TIME ' + Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'), x, y + 68);
  ctx.fillStyle = '#bff3ff';
  const prog = world.mission.id === 'islands'
    ? 'STOPS ' + Math.min(3, world.landings) + '/3'
    : 'RINGS ' + world.ringsHit + '/' + world.rings.length;
  ctx.fillText(prog + '   SPD ' + Math.round(world.plane.speed * 1.944) + ' KT', x, y + 90);
}

function drawMessages(ctx, world) {
  // Word-wrap long messages (the mission brief is ~100 chars) so they stay
  // inside the frame instead of running off both edges over the HUD.
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px monospace';
  const maxW = 900;
  let y = 128;
  for (const m of world.messages) {
    const alpha = clamp(m.ttl / 1.5, 0, 1);
    ctx.fillStyle = m.kind === 'bad' ? `rgba(255,90,74,${alpha})`
      : m.kind === 'good' ? `rgba(89,216,103,${alpha})`
      : m.kind === 'warn' ? `rgba(255,194,51,${alpha})` : `rgba(234,247,255,${alpha})`;
    const words = m.text.split(' ');
    const lines = [''];
    for (const w of words) {
      const trial = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w;
      if (ctx.measureText(trial).width > maxW && lines[lines.length - 1]) lines.push(w);
      else lines[lines.length - 1] = trial;
    }
    for (const line of lines) {
      ctx.fillText(line, VIEW.width / 2, y);
      y += 24;
    }
  }
}

function drawWarnings(ctx, world, time) {
  const blink = Math.floor(time * 3) % 2 === 0;
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px monospace';
  if (world.plane.stalled && blink) {
    ctx.fillStyle = '#ffb347';
    ctx.fillText('▲ STALL — NOSE DOWN ▲', VIEW.width / 2, 210);
  }
  if (world.plane.fuel < 20 && blink) {
    ctx.fillStyle = '#ff5a4a';
    ctx.fillText('LOW FUEL — LAND SOON', VIEW.width / 2, 238);
  }
  if (world.plane.inStorm) {
    ctx.fillStyle = '#c9d2ff';
    ctx.fillText('IN THE STORM — GET OUT', VIEW.width / 2, 266);
  }
  const vs = world.plane.speed * Math.sin(world.plane.pitch);
  if (world.plane.z < 130 && vs < -11 && blink) {
    ctx.fillStyle = '#ff5a4a';
    ctx.fillText('PULL UP', VIEW.width / 2, 300);
  }
}

function drawHud(ctx, world, time) {
  drawCompass(ctx, world);
  drawTape(ctx, 74, 150, 240, world.plane.speed * 1.944, 10, 'KT', 'AIRSPEED', (v) => String(Math.round(v)));
  drawTape(ctx, VIEW.width - 74, 150, 240, world.plane.z * 3.281, 100, 'FT', 'ALTITUDE', (v) => String(Math.round(v)));
  drawHorizon(ctx, world);
  drawBars(ctx, world);
  drawMinimap(ctx, world);
  drawScoreboard(ctx, world);
  drawMessages(ctx, world);
  drawWarnings(ctx, world, time);
}

function overlay(ctx, title, lines, accent) {
  ctx.fillStyle = 'rgba(4,12,22,0.55)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = accent || '#eaf7ff';
  ctx.font = 'bold 44px monospace';
  ctx.fillText(title, VIEW.width / 2, 210);
  ctx.font = '17px monospace';
  ctx.fillStyle = '#d7ecf7';
  let y = 258;
  for (const line of lines) { ctx.fillText(line, VIEW.width / 2, y); y += 30; }
}

function drawTitle(ctx, world, best) {
  overlay(ctx, 'MERIDIAN BAY', [], '#ffd27a');
  ctx.fillStyle = '#ffd27a';
  ctx.font = 'bold 30px monospace'; ctx.textAlign = 'center';
  ctx.fillText('A I R   R A L L Y', VIEW.width / 2, 250);
  ctx.fillStyle = '#d7ecf7';
  ctx.font = '16px monospace';
  ctx.fillText('Fly the bay. Thread the rings. Mind the storms. Bring her home.', VIEW.width / 2, 286);
  // Mission cards.
  const cardW = 330; const gap = 24; const total = cardW * 3 + gap * 2;
  let x = (VIEW.width - total) / 2;
  MISSIONS.forEach((m, i) => {
    panel(ctx, x, 320, cardW, 128);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffc233';
    ctx.font = 'bold 15px monospace';
    ctx.fillText((i + 1) + ' · ' + m.name, x + 16, 348);
    ctx.fillStyle = '#d7ecf7';
    ctx.font = '13px monospace';
    const words = m.blurb.split(' ');
    let line = ''; let ly = 372;
    for (const w of words) {
      if ((line + ' ' + w).length > 42) { ctx.fillText(line, x + 16, ly); ly += 18; line = w; }
      else line = line ? line + ' ' + w : w;
    }
    ctx.fillText(line, x + 16, ly);
    ctx.fillStyle = '#9fd8ef';
    ctx.fillText('LIMIT ' + Math.floor(m.timeLimit / 60) + ':' + String(m.timeLimit % 60).padStart(2, '0'), x + 16, 428);
    x += cardW + gap;
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#eaf7ff';
  ctx.font = '15px monospace';
  ctx.fillText('MOUSE steers · ARROWS bank & pitch · W/S throttle · SHIFT boost · SPACE airbrake · G gear · P pause · M mute', VIEW.width / 2, 486);
  ctx.fillStyle = '#ffd27a';
  ctx.font = 'bold 19px monospace';
  ctx.fillText('PRESS ENTER OR CLICK TO FLY — 1 / 2 / 3 PICKS A MISSION', VIEW.width / 2, 524);
  if (best > 0) {
    ctx.fillStyle = '#9fd8ef';
    ctx.font = '15px monospace';
    ctx.fillText('BEST SCORE ' + best, VIEW.width / 2, 556);
  }
}

function drawEnd(ctx, world, kind) {
  if (kind === 'crashed') {
    overlay(ctx, 'CRASHED', [
      world.crashReason || 'THE BAY CLAIMS ANOTHER',
      'SCORE ' + world.score + '   ·   RINGS ' + world.ringsHit + '/' + world.rings.length,
      'PRESS R TO FLY AGAIN',
    ], '#ff5a4a');
  } else if (kind === 'timeup') {
    overlay(ctx, 'OUT OF TIME', [
      'THE CLOCK RAN OUT OVER THE BAY',
      'SCORE ' + world.score + '   ·   RINGS ' + world.ringsHit + '/' + world.rings.length,
      'PRESS R TO TRY AGAIN',
    ], '#ffb347');
  } else {
    overlay(ctx, 'MISSION COMPLETE', [
      world.completeNote || 'WELL FLOWN, PILOT',
      'SCORE ' + world.score + '   ·   TIME LEFT ' + Math.round(world.timeLeft) + 's',
      'PRESS R FOR ANOTHER SORTIE — 1 / 2 / 3 CHANGES MISSION',
    ], '#59d867');
  }
}

/** Draw one frame. `screen` is title | play | paused | complete | crashed | timeup. */
export function drawScene(ctx, world, screen, time, best) {
  ctx.clearRect(0, 0, VIEW.width, VIEW.height);
  const cam = makeCamera(world.plane);
  drawSky(ctx, world.plane, cam);
  drawGround(ctx, world, cam);
  drawPeaks(ctx, world, cam);
  drawIslands(ctx, world, cam);
  for (const strip of world.strips) drawRunway(ctx, world, cam, strip);
  drawClouds(ctx, world, cam);
  drawLighthouse(ctx, world, cam, time);
  drawBuildings(ctx, world, cam);
  drawStorms(ctx, world, cam, time);
  drawRings(ctx, world, cam, time);
  drawBalloons(ctx, world, cam, time);
  drawPlane(ctx, world, time);
  // Vignette.
  const vg = ctx.createRadialGradient(VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.45, VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  if (screen === 'title') drawTitle(ctx, world, best || 0);
  else if (screen === 'paused') overlay(ctx, 'PAUSED', ['P — RESUME', 'R — RESTART THE SORTIE'], '#eaf7ff');
  else if (screen === 'crashed' || screen === 'complete' || screen === 'timeup') drawEnd(ctx, world, screen);
  else drawHud(ctx, world, time);
}

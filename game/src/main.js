// Meridian Bay Air Rally — game loop and screens. Wires input, the flight model, the
// renderer and the synth together; the title screen flies an attract pass behind it.
import { VIEW, STEP, MISSIONS } from './config.js';
import { createWorld, stepWorld, resetWorld, EVENT_RING, EVENT_CHECKPOINT, EVENT_LANDING, EVENT_CRASH, EVENT_COMPLETE, EVENT_TIMEUP } from './world.js';
import { drawScene } from './render.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { stageShot, autopilotInput } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(window.location.search);
const audio = createAudio();
const input = createInput(canvas);

let best = 0;
try { best = Number(window.localStorage.getItem('mbar-best') || 0) || 0; } catch (e) { /* no storage */ }

function saveBest(score) {
  if (score > best) {
    best = score;
    try { window.localStorage.setItem('mbar-best', String(best)); } catch (e) { /* no storage */ }
  }
}

function playEventSounds(events) {
  for (const ev of events) {
    if (ev === EVENT_RING || ev === EVENT_CHECKPOINT) audio.chime();
    else if (ev === EVENT_LANDING) audio.thud();
    else if (ev === EVENT_CRASH) audio.crash();
    else if (ev === EVENT_COMPLETE) { audio.chime(); audio.chime(); }
  }
}

// ---- Screenshot mode: ?shot=cover|rings|landing|storm&seed=N -----------------
// One deterministic frame from the real simulation, then stop. The browser (or the
// headless capture) screenshots exactly this frame.
if (params.has('shot')) {
  const seed = Number(params.get('seed') || 7);
  const { world, screen } = stageShot(params.get('shot') || 'cover', seed);
  drawScene(ctx, world, screen, world.time, world.score);
  window.__shotDone = true;
  window.__world = world;
} else {
  // ---- Live game -------------------------------------------------------------
  let world = createWorld((Date.now() % 2147483647) >>> 0, 'rally');
  let screen = 'title';
  let missionIndex = 0;
  let last = performance.now();

  function startMission(index) {
    missionIndex = index;
    world = createWorld((Date.now() % 2147483647) >>> 0, MISSIONS[index].id);
    screen = 'play';
    audio.unlock();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || STEP);
    last = now;
    input.update(dt);

    if (input.consume('mutePressed')) audio.toggleMute();
    if (input.consume('gearPressed') && screen === 'play') {
      world.plane.gearDown = !world.plane.gearDown;
    }
    if (input.consume('restartPressed') && screen !== 'title') {
      world = createWorld((Date.now() % 2147483647) >>> 0, MISSIONS[missionIndex].id);
      screen = 'play';
    }
    const pick = input.consume('missionPick');
    if (pick >= 1 && pick <= 3 && (screen === 'title' || screen === 'complete' || screen === 'crashed' || screen === 'timeup')) {
      startMission(pick - 1);
    }

    if (screen === 'title') {
      // Attract pass: the autopilot flies the bay behind the title card.
      stepWorld(world, autopilotInput(world, { throttle: 0.55 }), dt);
      if (world.status !== 'flying') resetWorld(world);
      if (input.anyPressed) {
        input.anyPressed = false;
        startMission(missionIndex);
      }
    } else if (screen === 'play') {
      if (input.consume('pausePressed')) { screen = 'paused'; }
      else {
        audio.unlock();
        const events = stepWorld(world, {
          bank: input.bank, pitch: input.pitch,
          throttle: input.throttle, brake: input.brake, boost: input.boost,
        }, dt);
        audio.setFlight(world.plane.speed, world.plane.throttle, world.plane.inStorm);
        playEventSounds(events);
        if (world.status === 'crashed') { screen = 'crashed'; saveBest(world.score); audio.crash(); }
        else if (world.status === 'complete') { screen = 'complete'; saveBest(world.score); }
        else if (world.status === 'timeup') { screen = 'timeup'; saveBest(world.score); }
        else if (world.status === 'landed') { /* stays on the runway until takeoff */ }
      }
    } else if (screen === 'paused') {
      if (input.consume('pausePressed')) screen = 'play';
    } else {
      // complete / crashed / timeup: Enter or click starts the same mission again.
      if (input.anyPressed) {
        input.anyPressed = false;
        startMission(missionIndex);
      }
    }

    drawScene(ctx, world, screen, world.time / 1, best);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

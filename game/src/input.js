// Keyboard + mouse input. Produces the same normalized control shape the flight model
// eats ({ bank, pitch, throttle, brake, boost }) so the live player, the autopilot
// and tests all steer through one seam.
import { clamp } from './random.js';

export function createInput(canvas) {
  const keys = new Set();
  const input = {
    bank: 0, pitch: 0, throttle: 0.62, brake: false, boost: false,
    mouseX: 0.5, mouseY: 0.5, mouseActive: false,
    gearPressed: false, pausePressed: false, mutePressed: false,
    restartPressed: false, missionPick: 0,
    anyPressed: false,
  };

  function onKeyDown(e) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.key.toLowerCase());
    input.anyPressed = true;
    if (e.key.toLowerCase() === 'g') input.gearPressed = true;
    if (e.key.toLowerCase() === 'p') input.pausePressed = true;
    if (e.key.toLowerCase() === 'm') input.mutePressed = true;
    if (e.key.toLowerCase() === 'r') input.restartPressed = true;
    if (e.key === '1') input.missionPick = 1;
    if (e.key === '2') input.missionPick = 2;
    if (e.key === '3') input.missionPick = 3;
    if (e.key === 'Enter') input.anyPressed = true;
  }
  function onKeyUp(e) { keys.delete(e.key.toLowerCase()); }
  function onMouseMove(e) {
    const rect = canvas.getBoundingClientRect();
    input.mouseX = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    input.mouseY = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    input.mouseActive = true;
  }
  function onMouseDown() { input.anyPressed = true; input.mouseActive = true; }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);

  // Recompute the stick every frame from keys and the pointer. Mouse steers when it
  // has moved; keys always override the mouse on their own axis.
  input.update = function update(dt) {
    let bank = 0; let pitch = 0;
    if (keys.has('arrowleft') || keys.has('a')) bank -= 1;
    if (keys.has('arrowright') || keys.has('d')) bank += 1;
    if (keys.has('arrowup')) pitch += 1;
    if (keys.has('arrowdown')) pitch -= 1;
    if (bank === 0 && input.mouseActive) bank = (input.mouseX - 0.5) * 2.4;
    if (pitch === 0 && input.mouseActive) pitch = (0.5 - input.mouseY) * 2.2;
    input.bank = clamp(bank, -1, 1);
    input.pitch = clamp(pitch, -1, 1);
    if (keys.has('w')) input.throttle = clamp(input.throttle + 0.55 * dt, 0, 1);
    if (keys.has('s')) input.throttle = clamp(input.throttle - 0.55 * dt, 0, 1);
    input.brake = keys.has(' ');
    input.boost = keys.has('shift');
  };

  input.consume = function consume(name) {
    const v = input[name];
    input[name] = name === 'missionPick' ? 0 : false;
    return v;
  };
  return input;
}

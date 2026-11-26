// Synthesized sound only — no audio files, no network. A WebAudio engine drone whose
// pitch follows speed, wind noise, a ring chime, a landing thud and a warning beep.
// Everything is guarded: with no user gesture yet (or no AudioContext at all, as in a
// headless screenshot run) every call is a silent no-op.
export function createAudio() {
  const audio = { muted: false, ctx: null, engine: null, engineGain: null, windGain: null, started: false };

  audio.unlock = function unlock() {
    if (audio.started) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audio.ctx = ctx;
      const master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      // Engine: two detuned saws through a lowpass.
      const osc1 = ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 55;
      const osc2 = ctx.createOscillator(); osc2.type = 'sawtooth'; osc2.frequency.value = 82;
      const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 320;
      const g = ctx.createGain(); g.gain.value = 0.05;
      osc1.connect(filt); osc2.connect(filt); filt.connect(g); g.connect(master);
      osc1.start(); osc2.start();
      audio.engine = [osc1, osc2]; audio.engineGain = g;
      // Wind: looped noise buffer through a bandpass.
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.6;
      const wg = ctx.createGain(); wg.gain.value = 0.0;
      noise.connect(bp); bp.connect(wg); wg.connect(master);
      noise.start();
      audio.windGain = wg;
      audio.master = master;
      audio.started = true;
    } catch (e) { /* audio unavailable: stay silent */ }
  };

  audio.setFlight = function setFlight(speed, throttle, inStorm) {
    if (!audio.started || audio.muted) return;
    try {
      const t = audio.ctx.currentTime;
      const f = 42 + speed * 0.55 + throttle * 22;
      audio.engine[0].frequency.setTargetAtTime(f, t, 0.1);
      audio.engine[1].frequency.setTargetAtTime(f * 1.5, t, 0.1);
      audio.engineGain.gain.setTargetAtTime(0.03 + throttle * 0.05, t, 0.1);
      audio.windGain.gain.setTargetAtTime(0.015 + speed * 0.00035 + (inStorm ? 0.05 : 0), t, 0.2);
    } catch (e) { /* ignore */ }
  };

  function tone(freq, dur, type, vol, when) {
    if (!audio.started || audio.muted) return;
    try {
      const ctx = audio.ctx;
      const o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, ctx.currentTime + (when || 0));
      g.gain.linearRampToValueAtTime(vol || 0.18, ctx.currentTime + (when || 0) + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (when || 0) + dur);
      o.connect(g); g.connect(audio.master);
      o.start(ctx.currentTime + (when || 0));
      o.stop(ctx.currentTime + (when || 0) + dur + 0.05);
    } catch (e) { /* ignore */ }
  }

  audio.chime = function chime() { tone(880, 0.35, 'sine', 0.2); tone(1318, 0.5, 'sine', 0.16, 0.09); };
  audio.thud = function thud() { tone(70, 0.4, 'sine', 0.4); tone(140, 0.2, 'triangle', 0.2); };
  audio.crash = function crash() { tone(55, 0.9, 'sawtooth', 0.3); tone(38, 1.1, 'square', 0.2, 0.05); };
  audio.beep = function beep() { tone(1200, 0.12, 'square', 0.08); };
  audio.toggleMute = function toggleMute() {
    audio.muted = !audio.muted;
    if (audio.master) audio.master.gain.value = audio.muted ? 0 : 0.5;
    return audio.muted;
  };
  return audio;
}

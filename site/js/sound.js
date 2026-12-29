// Small sounds, made on the spot so there's nothing to download. Off until someone turns them on, and only on that phone.
const NOTES = { // [pitch, start, length], in Hz and seconds
  done: [[660, 0, 0.12], [990, 0.08, 0.2]],
  finish: [[523, 0, 0.14], [659, 0.1, 0.14], [784, 0.2, 0.14], [1047, 0.3, 0.4]],
  box: [[392, 0, 0.12], [587, 0.1, 0.12], [880, 0.2, 0.35]],
  rare: [[587, 0, 0.12], [740, 0.09, 0.12], [880, 0.18, 0.12], [1175, 0.27, 0.6]],
};
let ctx = null;
export const soundsOn = () => localStorage.getItem('sounds') === 'on';
export function setSounds(on) { if (on) localStorage.setItem('sounds', 'on'); else localStorage.removeItem('sounds'); }
/** Phones only allow sound that starts from a tap, so call this in the tap when the sound comes later. */
export function wake() {
  if (!soundsOn()) return;
  try { ctx ??= new AudioContext(); if (ctx.state !== 'running') ctx.resume(); } catch { /* no sound on this phone */ }
}
export function play(name) {
  if (!soundsOn()) return;
  wake();
  if (!ctx) return;
  for (const [pitch, start, length] of NOTES[name]) {
    const at = ctx.currentTime + 0.01 + start, tone = ctx.createOscillator(), loud = ctx.createGain();
    tone.type = 'triangle'; tone.frequency.value = pitch;
    loud.gain.setValueAtTime(0, at); loud.gain.linearRampToValueAtTime(0.12, at + 0.015); loud.gain.exponentialRampToValueAtTime(0.0001, at + length);
    tone.connect(loud).connect(ctx.destination); tone.start(at); tone.stop(at + length + 0.02);
  }
}

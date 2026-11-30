let audio;
const samples = new Map();

// Roll: Joseph Sardin, BigSoundBank #2400 (CC0). Hits: Virtuosity Drums (CC0).
function loadSample(file) {
  if (!samples.has(file)) {
    const sample = fetch(new URL(file, import.meta.url)).then(async response => {
      if (!response.ok) throw new Error('Could not load roulette audio');
      return audio.decodeAudioData(await response.arrayBuffer());
    }).catch(() => {
      samples.delete(file);
      return null;
    });
    samples.set(file, sample);
  }
  return samples.get(file);
}

export function prepareRouletteSound() {
  // Safari treats Web Audio effects as ambient unless the page requests playback audio.
  try {
    if (navigator.audioSession?.type !== undefined && navigator.audioSession.type !== 'playback') {
      navigator.audioSession.type = 'playback';
    }
  } catch {
    // Keep standard audio available if the browser rejects the session type.
  }
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  try {
    audio ||= new AudioContext();
    const ready = audio.state === 'running' ? Promise.resolve(true) : audio.resume().then(() => true, () => false);
    const prepare = file => Promise.all([ready, loadSample(file)]).then(([running, buffer]) => running ? buffer : null);
    return {
      roll: prepare('roulette-drum-roll.mp3'),
      snare: prepare('roulette-snare.m4a'),
      crash: prepare('roulette-cymbal.m4a')
    };
  } catch {
    // The draw still works when audio is unavailable.
  }
}

function hit(buffer, at, level, duration = buffer.duration) {
  const source = audio.createBufferSource();
  const gain = audio.createGain();
  source.buffer = buffer;
  duration = Math.min(duration, buffer.duration);
  gain.gain.value = level;
  gain.gain.setValueAtTime(level, at + duration * 0.7);
  gain.gain.linearRampToValueAtTime(0, at + duration);
  source.connect(gain).connect(audio.destination);
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  source.start(at);
  source.stop(at + duration);
  return source;
}

export function startDrumRoll(buffer, duration) {
  const source = audio.createBufferSource();
  const gain = audio.createGain();
  const start = audio.currentTime + 0.015;
  const end = start + duration / 1000;
  source.buffer = buffer;
  source.loop = true;
  // Loop the sustained roll before the recorded release.
  source.loopStart = 0.5;
  source.loopEnd = Math.min(1.9, source.buffer.duration - 0.4);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.26, start + 0.045);
  gain.gain.linearRampToValueAtTime(0.42, end - 0.025);
  gain.gain.linearRampToValueAtTime(0, end);
  source.connect(gain).connect(audio.destination);
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  source.start(start, source.loopStart);
  source.stop(end);
  return () => {
    if (audio.currentTime < end) source.stop();
  };
}

export function playWinnerSound(sound, buffers) {
  if (!audio || audio.state !== 'running' || sound === 'off') return;
  const at = audio.currentTime + 0.015;
  const {snare, crash} = buffers || {};
  if (sound === 'chime') {
    [659, 784, 1047].forEach((frequency, i) => {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      const start = at + i * 0.075;
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0.045, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      tone.connect(gain).connect(audio.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(start);
      tone.stop(start + 0.28);
    });
    return;
  }
  if (sound === 'snare' && snare) hit(snare, at, 0.45);
  if (crash) hit(crash, at, sound === 'crash' ? 0.64 : 0.58, 1.05);
}

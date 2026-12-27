// Sons synthétisés : aucun fichier audio à charger.
let audio;

function note(type, frequency, delay, length, volume) {
  const start = audio.currentTime + delay;
  const oscillator = audio.createOscillator(), gain = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + length);
}

export function playSound(brilliant) {
  // Les navigateurs n'autorisent le son qu'après une action de l'utilisateur.
  audio ??= new AudioContext();
  if (audio.state !== 'running') audio.resume();
  note('triangle', 190, 0, 0.09, 0.5);
  note('sine', 850, 0, 0.03, 0.2);
  if (brilliant) [659, 831, 988, 1319].forEach((f, i) => note('sine', f, 0.08 + i * 0.09, 0.7, 0.18));
}

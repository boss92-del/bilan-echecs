import { terminalEval } from './review.js';

// Pas de limite de temps : un téléphone lent donnerait un autre bilan qu'un ordinateur.
const LIMITS = 'go depth 16 nodes 600000';

export function startEngine() {
  const worker = new Worker('vendor/stockfish-19-lite-single.js');
  let onLine, onFail;
  worker.onmessage = e => onLine?.(String(e.data));
  worker.onerror = e => { e.preventDefault(); onFail?.(new Error("Le moteur d'analyse n'a pas pu démarrer.")); };
  const run = (commands, until, onInfo) => new Promise((resolve, reject) => {
    onFail = reject;
    onLine = line => (line.startsWith(until) ? resolve() : onInfo?.(line));
    commands.forEach(c => worker.postMessage(c));
  });
  return {
    stop: () => worker.terminate(),
    init: () => run(['uci', 'setoption name MultiPV value 2', 'isready'], 'readyok'),
    async analyse(fen) {
      const sign = fen.split(' ')[1] === 'w' ? 1 : -1; // le moteur parle du point de vue du joueur au trait
      const lines = [];
      await run(['ucinewgame', `position fen ${fen}`, LIMITS], 'bestmove', line => {
        const m = line.match(/ multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*? pv (\S+)/);
        if (m) lines[m[1] - 1] = { [m[2]]: sign * m[3], uci: m[4] };
      });
      if (!lines[0]) throw new Error("Le moteur n'a renvoyé aucune évaluation.");
      return lines;
    },
  };
}

// Analyse toutes les positions en parallèle sur quelques moteurs ; signal permet d'abandonner.
export async function analyseAll(fens, signal, onProgress) {
  const evals = [];
  let next = 0, done = 0;
  const count = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1), fens.length);
  const engines = Array.from({ length: count }, startEngine);
  const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  try {
    await Promise.race([aborted, Promise.all(engines.map(async engine => {
      await engine.init();
      while (next < fens.length) {
        const i = next++;
        evals[i] = terminalEval(fens[i]) ?? await engine.analyse(fens[i]);
        onProgress(++done / fens.length);
      }
    }))]);
    return evals;
  } finally {
    engines.forEach(e => e.stop());
  }
}

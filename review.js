// Logique du bilan, sans DOM ni moteur : voir review.test.mjs.
import { Chess } from './vendor/chess.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export const epd = fen => fen.split(' ').slice(0, 4).join(' ');

// Chances de gain des Blancs en % (formule publiée par Lichess), mat = 10 pions.
export function winPercent({ cp, mate }) {
  const c = mate != null ? (mate > 0 ? 1000 : -1000) : clamp(cp, -1000, 1000);
  return 100 / (1 + Math.exp(-0.00368208 * c));
}

// Évaluation d'une position finie, que le moteur ne peut pas analyser ; null si la partie continue.
export function terminalEval(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return [{ mate: c.turn() === 'w' ? -1 : 1, over: true }];
  if (c.isDraw()) return [{ cp: 0, over: true }];
  return null;
}

// shortcut: un seul échange regardé, une contre-attaque peut passer pour un sacrifice ; faire un vrai calcul d'échanges si trop de faux « brillants ».
export function isSacrifice(move) {
  const gained = VALUE[move.captured] ?? 0;
  return new Chess(move.after).moves({ verbose: true }).some(reply => {
    if (!reply.captured || reply.captured === 'p') return false;
    const recapture = new Chess(reply.after).moves({ verbose: true }).some(m => m.to === reply.to);
    return VALUE[reply.captured] - (recapture ? VALUE[reply.piece] : 0) - gained >= 2;
  });
}

function classify({ move, lines, loss, previousLoss, winBefore, winAfter, inBook }) {
  if (inBook) return 'book';
  const isBest = lines[0].uci === move.lan;
  const second = lines[1] && (move.color === 'w' ? winPercent(lines[1]) : 100 - winPercent(lines[1]));
  if (second != null && loss <= 2) {
    if (winAfter >= 50 && second < 90 && isSacrifice(move)) return 'brilliant';
    if (isBest && !move.captured && !move.san.endsWith('#') && winBefore - second >= 15) return 'great';
  }
  if (isBest) return 'best';
  if (loss < 2) return 'excellent';
  if (loss < 5) return 'good';
  // L'adversaire vient de se tromper et l'occasion est perdue, sans se retrouver plus mal qu'avant son erreur.
  if (loss >= 10 && previousLoss >= 10 && winAfter >= winBefore - previousLoss - 5) return 'miss';
  if (loss < 10) return 'inaccuracy';
  return loss < 20 ? 'mistake' : 'blunder';
}

// Précision d'une partie selon la méthode publiée par Lichess : moyenne pondérée par la volatilité et moyenne harmonique.
function gameAccuracy(moves, wins, color) {
  const size = clamp(Math.floor(moves.length / 10), 2, 8);
  let weighted = 0, weights = 0, inverse = 0, count = 0;
  moves.forEach((m, i) => {
    if (m.color !== color) return;
    const start = Math.max(0, i + 2 - size);
    const window = wins.slice(start, start + size);
    const mean = window.reduce((a, b) => a + b, 0) / window.length;
    const weight = clamp(Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length), 0.5, 12);
    const accuracy = clamp(103.1668 * Math.exp(-0.04354 * m.loss) - 2.1669, 1, 100);
    weighted += accuracy * weight; weights += weight; inverse += 1 / accuracy; count++;
  });
  return count ? (weighted / weights + count / inverse) / 2 : null;
}

// history : coups détaillés de chess.js ; evals[i] : lignes du moteur avant le coup i (point de vue des Blancs).
export function buildReview(history, evals, book) {
  const wins = evals.map(lines => winPercent(lines[0]));
  let inBook = true, opening = '', previousLoss = 0;
  const moves = history.map((move, i) => {
    const name = book[epd(move.after)];
    inBook &&= name !== undefined;
    if (inBook && name) opening = name;
    const pov = w => (move.color === 'w' ? w : 100 - w);
    const winBefore = pov(wins[i]), winAfter = pov(wins[i + 1]);
    const loss = evals[i][0].uci === move.lan ? 0 : Math.max(0, winBefore - winAfter);
    const kind = classify({ move, lines: evals[i], loss, previousLoss, winBefore, winAfter, inBook });
    previousLoss = loss;
    return { color: move.color, loss, kind };
  });
  return { moves, wins, opening, accuracy: { w: gameAccuracy(moves, wins, 'w'), b: gameAccuracy(moves, wins, 'b') } };
}

// Positions où le joueur a raté un coup nettement supérieur à tous les autres, sans être déjà perdu.
export function findPuzzles(history, evals, review, color) {
  const pov = line => (color === 'w' ? winPercent(line) : 100 - winPercent(line));
  return history.flatMap((move, i) => {
    const [best, second] = evals[i];
    if (move.color !== color || review.moves[i].loss < 10 || !second) return [];
    if (pov(best) < 40 || pov(best) - pov(second) < 10) return [];
    const last = history[i - 1];
    return [{ fen: move.before, best: best.uci, played: move.san, last: last ? [last.from, last.to] : [] }];
  });
}

// node review.test.mjs
import assert from 'node:assert/strict';
import { Chess } from './vendor/chess.js';
import { buildReview, epd, findPuzzles, isSacrifice, terminalEval, winPercent } from './review.js';

const play = (...sans) => { const c = new Chess(); sans.forEach(s => c.move(s)); return c.history({ verbose: true }); };
const cp = (v, uci) => ({ cp: v, uci });

assert.equal(winPercent({ cp: 0 }), 50);
assert.ok(winPercent({ mate: -3 }) < 3);

// Mat du berger : les Noirs gaffent, les Blancs matent.
const mate = play('e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#');
assert.equal(terminalEval(mate.at(-1).after)[0].mate, 1);
assert.equal(terminalEval(mate[0].after), null);
const evals = [[cp(20, 'e2e4')], [cp(20, 'e7e5')], [cp(20, 'g1f3')], [cp(10, 'g8f6')], [cp(10, 'g1f3')],
  [cp(-20, 'g7g6')], [{ mate: 1, uci: 'h5f7' }], terminalEval(mate.at(-1).after)];
const review = buildReview(mate, evals, { [epd(mate[0].after)]: 'Partie du pion roi' });
assert.equal(review.opening, 'Partie du pion roi');
assert.deepEqual(review.moves.map(m => m.kind), ['book', 'best', 'excellent', 'excellent', 'good', 'blunder', 'best']);
assert.ok(review.accuracy.w > 90 && review.accuracy.b < 70);

// Même perte des deux côtés : la perspective des Noirs doit être symétrique ; puis occasion manquée.
const quiet = play('a3', 'a6', 'h3');
const missed = buildReview(quiet, [[cp(0, 'e2e4')], [cp(0, 'e7e5')], [cp(300, 'e2e4')], [cp(0, 'e7e5')]], {});
assert.deepEqual(missed.moves.map(m => m.kind), ['excellent', 'blunder', 'miss']);

// Problèmes : la gaffe des Noirs n'en donne un que si un seul coup était bon, et seulement pour les Noirs.
const puzzlesWith = second => {
  const lines = evals.with(5, [cp(-20, 'g7g6'), second]);
  return ['w', 'b'].map(color => findPuzzles(mate, lines, buildReview(mate, lines, {}), color));
};
assert.deepEqual(puzzlesWith({ mate: 1, uci: 'a7a6' }),
  [[], [{ fen: mate[5].before, best: 'g7g6', played: 'Nf6', last: ['d1', 'h5'] }]]);
assert.deepEqual(puzzlesWith(cp(0, 'd8e7')), [[], []]);

// Sacrifice de la dame accepté ou non ; un échange égal n'en est pas un.
const c = new Chess('4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1');
assert.equal(isSacrifice(c.move('Qa4+')), false);
assert.equal(isSacrifice(new Chess('4k3/3p4/8/8/8/8/8/3QK3 w - - 0 1').move('Qxd7+')), true);
assert.equal(isSacrifice(new Chess('3qk3/8/8/8/8/8/3Q4/3RK3 w - - 0 1').move('Qd4')), false);
console.log('OK');

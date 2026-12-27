import { Chess } from './vendor/chess.js';
import { Chessground } from './vendor/chessground.min.js';
import { analyseAll, startEngine } from './engine.js';
import { buildReview, findPuzzles, terminalEval, winPercent } from './review.js';
import { playSound } from './sounds.js';

const API = 'https://api.chess.com/pub/player/';
const KINDS = {
  brilliant: ['Brillant', '!!', '#1baca6'],
  great: ['Très bon', '!', '#5b8bb0'],
  best: ['Meilleur', '★', '#7fa650'],
  excellent: ['Excellent', '✓', '#7fa650'],
  good: ['Bon', '+', '#77915f'],
  book: ['Théorique', 'T', '#a88865'],
  inaccuracy: ['Imprécision', '?!', '#e0ac2b'],
  mistake: ['Erreur', '?', '#e58f2a'],
  miss: ['Occasion manquée', '×', '#ee6b55'],
  blunder: ['Gaffe', '??', '#ca3431'],
};
const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
const PACE = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapide', daily: 'Différé' };

const $ = id => document.getElementById(id);
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const frenchSan = san => san.replace(/[KQRBN]/g, p => ({ K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C' })[p]);
const day = seconds => new Date(seconds * 1000).toLocaleDateString('fr-FR');
const number = x => x.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/* ---------- Accueil : pseudo et liste des parties ---------- */

let user, archives = [], games = [], loadId = 0;

async function getJson(url) {
  let response;
  try { response = await fetch(url, { cache: 'no-cache' }); } catch { throw new Error('chess.com est injoignable. Vérifiez votre connexion.'); }
  if (response.status === 404) throw new Error('Joueur introuvable sur chess.com.');
  if (response.status === 429) throw new Error('Trop de requêtes vers chess.com. Réessayez dans une minute.');
  if (!response.ok) throw new Error(`chess.com a répondu par une erreur (${response.status}).`);
  return response.json();
}

async function connect(name) {
  const id = ++loadId;
  user = name.toLowerCase();
  archives = [];
  games = [];
  $('puzzles').hidden = $('refresh').hidden = true;
  $('games').replaceChildren();
  $('older').hidden = true;
  $('status').textContent = 'Chargement des parties…';
  try {
    const found = (await getJson(`${API}${encodeURIComponent(user)}/games/archives`)).archives;
    if (id !== loadId) return;
    archives = found;
    localStorage.setItem('username', name);
    if (archives.length) await loadMonth();
    else $('status').textContent = 'Aucune partie terminée pour ce joueur.';
  } catch (error) {
    if (id === loadId) $('status').textContent = error.message;
  }
}

async function loadMonth() {
  const id = loadId;
  $('older').disabled = true;
  $('status').textContent = 'Chargement des parties…';
  try {
    const month = (await getJson(archives.at(-1))).games;
    if (id !== loadId) return;
    archives.pop();
    const playable = newGames(month);
    games.push(...playable);
    $('puzzles').hidden = $('refresh').hidden = !games.length;
    $('games').append(...playable.map(gameRow));
    $('status').textContent = $('games').children.length ? '' : 'Aucune partie classique ce mois-ci.';
  } catch (error) {
    if (id === loadId) $('status').textContent = error.message;
  } finally {
    if (id === loadId) { $('older').disabled = false; $('older').hidden = !archives.length; }
  }
}

// Les variantes (Chess960, etc.) ne suivent pas les règles gérées ici.
function newGames(month) {
  const known = new Set(games.map(g => g.url));
  return month.filter(g => g.rules === 'chess' && g.pgn && !known.has(g.url)).reverse();
}

// Ajoute en tête les parties terminées depuis le chargement, sans perdre les mois déjà affichés.
async function refresh() {
  if (!user || $('home').hidden) return;
  if (!games.length) { connect($('username').value); return; }
  const id = loadId;
  $('refresh').disabled = true;
  $('status').textContent = 'Actualisation…';
  try {
    const latest = (await getJson(`${API}${encodeURIComponent(user)}/games/archives`)).archives.at(-1);
    const month = (await getJson(latest)).games;
    if (id !== loadId) return;
    const added = newGames(month);
    games.unshift(...added);
    $('games').prepend(...added.map(gameRow));
    $('status').textContent = added.length ? '' : "Aucune nouvelle partie publiée par chess.com pour l'instant.";
  } catch (error) {
    if (id === loadId) $('status').textContent = error.message;
  } finally {
    $('refresh').disabled = false;
  }
}

const userColor = game => (game.white.username.toLowerCase() === user ? 'white' : 'black');

function gameRow(game) {
  const color = userColor(game);
  const other = game[color === 'white' ? 'black' : 'white'];
  const { result } = game[color];
  const [label, css] = result === 'win' ? ['Victoire', 'win'] : DRAWS.includes(result) ? ['Nulle', 'draw'] : ['Défaite', 'loss'];
  return el('li', {}, el('button', { onclick: () => openGame(game, color) },
    el('span', { className: `result ${css}`, textContent: label }),
    el('span', { className: 'opponent', textContent: `${other.username} (${other.rating})` }),
    el('span', { className: 'meta', textContent: [
      color === 'white' ? 'Blancs' : 'Noirs',
      PACE[game.time_class] ?? game.time_class,
      day(game.end_time),
    ].join(' · ') })));
}

$('login').onsubmit = e => { e.preventDefault(); connect($('username').value); };
$('older').onclick = loadMonth;
$('refresh').onclick = refresh;
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

/* ---------- Bilan ---------- */

const board = Chessground($('board'), {
  animation: { duration: 150 }, drawable: { enabled: false }, premovable: { enabled: false },
  movable: { free: false, events: { after: playMove } },
});
// line : coups affichés, soit la partie (history), soit la variante essayée en mode exploration.
let current; // { history, line, start, evals, known, review, exploring, ply, abort }

function readGame(game) {
  const chess = new Chess();
  try { chess.loadPgn(game.pgn); } catch { return null; }
  return chess.history({ verbose: true });
}

async function evaluate(history, signal) {
  const fens = [history[0].before, ...history.map(m => m.after)];
  const [book, evals] = await Promise.all([getBook(), analyseAll(fens, signal, p => { $('bar').value = p; })]);
  return { evals, known: new Map(fens.map((fen, i) => [fen, evals[i]])), review: buildReview(history, evals, book) };
}

function showProgress(text) {
  $('progress').hidden = false;
  $('progress-text').textContent = text;
  $('bar').hidden = false;
  $('bar').value = 0;
}

function showView(puzzle) {
  $('home').hidden = true;
  $('review').hidden = false;
  $('review').classList.toggle('puzzle', puzzle);
  window.history.pushState('review', '');
  scrollTo(0, 0);
}

function showSource(url) {
  $('source').href = url;
  $('source').hidden = !/^https:\/\/www\.chess\.com\//.test(url);
}

async function openGame(game, color) {
  const history = readGame(game);
  if (!history) { $('status').textContent = 'Cette partie est illisible.'; return; }
  if (!history.length) { $('status').textContent = "Cette partie n'a aucun coup à analyser."; return; }

  const abort = new AbortController();
  const state = current = { history, line: history, start: history[0].before, exploring: false, ply: 0, abort };
  showView(false);

  const name = side => `${game[side].username} (${game[side].rating})`;
  $('top').textContent = name(color === 'white' ? 'black' : 'white');
  $('bottom').textContent = name(color);
  $('evalbar').classList.toggle('flipped', color === 'black');
  showSource(game.url);
  $('opening').textContent = '';
  $('summary').replaceChildren();
  $('graph').replaceChildren();
  showProgress('Analyse en cours…');
  $('explore').hidden = true;
  board.set({ orientation: color });
  setExploring(false);

  try {
    const result = await evaluate(history, abort.signal);
    if (state !== current) return;
    Object.assign(state, result);
    savePuzzles(game, history, result);
    $('progress').hidden = true;
    $('explore').hidden = false;
    renderSummary(game);
    renderGraph();
    renderMoves();
    go(state.ply);
  } catch (error) {
    if (state !== current) return;
    abort.abort();
    $('bar').hidden = true;
    $('progress-text').textContent = `Analyse interrompue : ${error.message}`;
  }
}

async function getBook() {
  const response = await fetch('book.json');
  if (!response.ok) throw new Error("le livre d'ouvertures n'a pas pu être chargé.");
  return response.json();
}

function badge(kind) {
  const [label, symbol, color] = KINDS[kind];
  const node = el('span', { className: 'badge', textContent: symbol, title: label });
  node.style.background = color;
  return node;
}

function renderSummary(game) {
  const { moves, accuracy, opening } = current.review;
  $('opening').textContent = opening && `Ouverture : ${opening}`;
  const count = (kind, color) => moves.filter(m => m.kind === kind && m.color === color).length;
  const row = (head, w, b, className = '') => el('tr', { className },
    el('th', { scope: 'row' }, ...head), el('td', { textContent: w }), el('td', { textContent: b }));
  const percent = x => (x == null ? '–' : number(x));
  $('summary').replaceChildren(
    el('thead', {}, el('tr', {}, el('td'),
      el('th', { scope: 'col', textContent: game.white.username }), el('th', { scope: 'col', textContent: game.black.username }))),
    el('tbody', {}, row(['Précision'], percent(accuracy.w), percent(accuracy.b), 'accuracy'),
      ...Object.keys(KINDS).map(k => row([badge(k), KINDS[k][0]], count(k, 'w'), count(k, 'b')))));
}

function renderMoves() {
  const { line, review, exploring } = current;
  const items = [];
  line.forEach((move, i) => {
    const button = el('button', { onclick: () => go(i + 1) }, frenchSan(move.san));
    if (review && !exploring) button.append(badge(review.moves[i].kind));
    if (move.color === 'w' || !i) items.push(el('li', { value: move.before.split(' ')[5] }));
    items.at(-1).append(button);
  });
  $('moves').replaceChildren(...items);
}

function renderGraph() {
  const { wins } = current.review;
  const svg = $('graph'), last = wins.length - 1;
  svg.setAttribute('viewBox', `0 0 ${last} 100`);
  const points = wins.map((w, i) => `${i},${100 - w}`).join(' ');
  svg.innerHTML = `<polygon points="0,100 ${points} ${last},100"/><line class="half" x1="0" x2="${last}" y1="50" y2="50"/><line class="cursor" y1="0" y2="100"/>`;
  svg.onclick = e => {
    const box = svg.getBoundingClientRect();
    go(Math.round((e.clientX - box.left) / box.width * last));
  };
}

function setExploring(exploring) {
  current.exploring = exploring;
  if (!exploring) {
    // Retour à la partie, là où la variante l'a quittée.
    const { line, history } = current;
    const split = line.findIndex((move, i) => move !== history[i]);
    if (split >= 0) current.ply = Math.min(current.ply, split);
    current.line = history;
  }
  $('explore').setAttribute('aria-pressed', exploring);
  $('explore').textContent = exploring ? 'Revenir au bilan' : 'Chercher le meilleur coup';
  for (const id of ['graph', 'opening', 'summary']) $(id).toggleAttribute('hidden', exploring);
  board.set({ viewOnly: !exploring });
  board.redrawAll();
  renderMoves();
  go(current.ply);
}
$('explore').onclick = () => setExploring(!current.exploring);

function playMove(from, to) {
  if (current.puzzle) { tryMove(from, to); return; }
  const { line, ply, start } = current;
  // shortcut: promotion toujours en dame ; proposer un choix si les sous-promotions manquent.
  const move = new Chess(line[ply - 1]?.after ?? start).move({ from, to, promotion: 'q' });
  if (line[ply]?.lan !== move.lan) {
    current.line = [...line.slice(0, ply), move];
    renderMoves();
  }
  go(ply + 1);
}

// Un seul moteur, une position à la fois ; celles que l'utilisateur a déjà quittées sont sautées.
let explorer, queue = Promise.resolve();
function findBest(state, fen) {
  queue = queue.then(async () => {
    const wanted = () => state === current && state.exploring && (state.line[state.ply - 1]?.after ?? state.start) === fen;
    if (!wanted() || state.known.has(fen)) return;
    try {
      if (!explorer) { explorer = startEngine(); await explorer.init(); }
      state.known.set(fen, terminalEval(fen) ?? await explorer.analyse(fen));
      if (wanted()) go(state.ply);
    } catch (error) {
      explorer?.stop();
      explorer = null;
      if (wanted()) $('comment').textContent = `Analyse interrompue : ${error.message}`;
    }
  });
}

function legalMoves(chess) {
  const dests = new Map();
  for (const { from, to } of chess.moves({ verbose: true })) dests.set(from, [...(dests.get(from) ?? []), to]);
  return dests;
}

function showEval(line) {
  $('evalbar').firstElementChild.style.height = `${winPercent(line)}%`;
  $('evalbar').setAttribute('aria-label', `Évaluation : ${formatEval(line)}`);
}

function formatEval(line) {
  if (line.mate != null) return line.over ? 'Mat' : `M${Math.abs(line.mate)}`;
  return (line.cp > 0 ? '+' : line.cp < 0 ? '−' : '') + number(Math.abs(line.cp) / 100);
}

function go(ply) {
  const { line: moves, evals, known, review, exploring, ply: before } = current;
  ply = current.ply = Math.min(moves.length, Math.max(0, ply));
  const move = moves[ply - 1];
  const fen = move ? move.after : current.start;
  const chess = new Chess(fen);
  if (ply !== before) playSound(!exploring && ply > before && review?.moves[ply - 1].kind === 'brilliant');
  const shapes = [];
  const comment = [];

  if (exploring) {
    const line = known.get(fen)?.[0];
    if (!line) {
      comment.push('Recherche du meilleur coup…');
      findBest(current, fen);
    } else {
      if (line.over) comment.push(line.mate ? 'Échec et mat.' : 'Partie nulle.');
      else {
        comment.push(`Meilleur coup : ${frenchSan(new Chess(fen).move(line.uci).san)}. Évaluation : ${formatEval(line)}`);
        shapes.push({ orig: line.uci.slice(0, 2), dest: line.uci.slice(2, 4), brush: 'green' });
      }
      showEval(line);
    }
  } else if (review) {
    const line = evals[ply][0];
    if (move) {
      const { kind } = review.moves[ply - 1];
      const [label, symbol, color] = KINDS[kind];
      comment.push(badge(kind), `${frenchSan(move.san)} : ${label.toLowerCase()}. `);
      shapes.push({ orig: move.to, label: { text: symbol, fill: color } });
      const best = evals[ply - 1][0].uci;
      if (kind !== 'book' && best !== move.lan) {
        const san = new Chess(move.before).move(best).san;
        comment.push(`Le meilleur coup était ${frenchSan(san)}. `);
        shapes.push({ orig: best.slice(0, 2), dest: best.slice(2, 4), brush: 'green' });
      }
    }
    comment.push(`Évaluation : ${formatEval(line)}`);
    showEval(line);
    const cursor = $('graph').querySelector('.cursor');
    cursor.setAttribute('x1', ply);
    cursor.setAttribute('x2', ply);
  } else {
    $('evalbar').firstElementChild.style.height = '50%';
  }

  board.cancelMove();
  board.set({
    fen,
    turnColor: chess.turn() === 'w' ? 'white' : 'black',
    movable: exploring ? { color: 'both', dests: legalMoves(chess) } : { color: undefined },
    lastMove: move ? [move.from, move.to] : [],
    check: chess.inCheck(),
    drawable: { autoShapes: shapes },
  });
  $('comment').replaceChildren(...comment);
  $('moves').querySelector('[aria-current]')?.removeAttribute('aria-current');
  const active = $('moves').querySelectorAll('button')[ply - 1];
  active?.setAttribute('aria-current', 'true');
  // Fait défiler la liste seule, jamais la page.
  if (active) $('moves').scrollTop = active.offsetTop - $('moves').clientHeight / 2;
  document.querySelectorAll('[data-go="first"],[data-go="prev"]').forEach(b => { b.disabled = ply === 0; });
  document.querySelectorAll('[data-go="next"],[data-go="last"]').forEach(b => { b.disabled = ply === moves.length; });
}

/* ---------- Problèmes personnalisés ---------- */

// Par joueur, sur cet appareil : adresses des parties déjà analysées et problèmes trouvés.
const puzzleKey = () => `puzzles:${user}`;
const loadPuzzles = () => JSON.parse(localStorage.getItem(puzzleKey())) ?? { games: [], list: [] };
function storePuzzles(store) {
  // Mémoire pleine ou interdite : les problèmes seront seulement recalculés la prochaine fois.
  try { localStorage.setItem(puzzleKey(), JSON.stringify(store)); } catch (error) { console.warn(error); }
}

function savePuzzles(game, history, { evals, review }) {
  const store = loadPuzzles();
  if (store.games.includes(game.url)) return [];
  const color = userColor(game);
  const found = findPuzzles(history, evals, review, color[0]).map(p => ({
    ...p, url: game.url, opponent: game[color === 'white' ? 'black' : 'white'].username, date: game.end_time,
  }));
  store.games.push(game.url);
  store.list.push(...found);
  storePuzzles(store);
  return found;
}

const sameAs = a => b => a.url === b.url && a.fen === b.fen;

function openPuzzles() {
  // pending : à résoudre dans cette session ; done : parties déjà fouillées, même si la mémoire est indisponible.
  const { games: done, list } = loadPuzzles();
  current = { puzzle: {}, pending: list.filter(p => !p.solved), done: new Set(done), abort: new AbortController() };
  showView(true);
  nextPuzzle();
}

async function nextPuzzle() {
  const state = current;
  state.puzzle = {};
  $('solution').disabled = $('next-puzzle').disabled = true;
  $('comment').textContent = '';
  try {
    while (!state.pending.length) {
      const game = games.find(g => !state.done.has(g.url));
      if (game) {
        const history = readGame(game);
        if (history?.length) {
          showProgress(`Recherche de problèmes dans votre partie du ${day(game.end_time)}…`);
          const result = await evaluate(history, state.abort.signal);
          if (state !== current) return;
          state.pending.push(...savePuzzles(game, history, result));
        }
        state.done.add(game.url);
      } else {
        const left = archives.length;
        if (left) await loadMonth();
        if (state !== current) return;
        if (left === archives.length) {
          throw new Error(left ? $('status').textContent : 'Aucun autre problème trouvé dans vos parties.');
        }
      }
    }
    $('progress').hidden = true;
    showPuzzle(state.pending.shift());
  } catch (error) {
    if (state !== current) return;
    $('progress').hidden = true;
    $('comment').textContent = error.message;
  }
}

function showPuzzle(puzzle) {
  current.puzzle = puzzle;
  const white = puzzle.fen.split(' ')[1] === 'w';
  $('top').textContent = puzzle.opponent;
  $('bottom').textContent = $('username').value;
  showSource(puzzle.url);
  board.set({ orientation: white ? 'white' : 'black' });
  setPuzzleBoard(puzzle.fen, puzzle.last, true);
  $('solution').disabled = $('next-puzzle').disabled = false;
  $('comment').textContent = `Votre partie du ${day(puzzle.date)}. Trouvez le meilleur coup pour les ${white ? 'Blancs' : 'Noirs'}.`;
}

function setPuzzleBoard(fen, lastMove, playable) {
  const chess = new Chess(fen);
  board.cancelMove();
  board.set({
    fen, lastMove, check: chess.inCheck(), viewOnly: !playable, turnColor: chess.turn() === 'w' ? 'white' : 'black',
    movable: { color: 'both', dests: legalMoves(chess) }, drawable: { autoShapes: [] },
  });
  board.redrawAll();
}

function tryMove(from, to) {
  const { puzzle } = current;
  playSound();
  if (from + to === puzzle.best.slice(0, 4)) {
    const store = loadPuzzles();
    const saved = store.list.find(sameAs(puzzle));
    if (saved) { saved.solved = true; storePuzzles(store); }
    endPuzzle('Bien joué');
    return;
  }
  const { san } = new Chess(puzzle.fen).move({ from, to, promotion: 'q' });
  setPuzzleBoard(puzzle.fen, puzzle.last, true);
  $('comment').textContent = `${frenchSan(san)} n'est pas le meilleur coup${san === puzzle.played ? ", c'est celui que vous aviez joué" : ''}. Réessayez.`;
}

function endPuzzle(prefix) {
  const { puzzle } = current;
  const move = new Chess(puzzle.fen).move(puzzle.best);
  setPuzzleBoard(move.after, [move.from, move.to], false);
  $('solution').disabled = true;
  $('comment').textContent = `${prefix} : ${frenchSan(move.san)}. Dans la partie, vous aviez joué ${frenchSan(puzzle.played)}.`;
}

$('puzzles').onclick = openPuzzles;
$('next-puzzle').onclick = nextPuzzle;
$('solution').onclick = () => { playSound(); endPuzzle('Solution'); };

/* ---------- Navigation ---------- */

const target = { first: () => 0, prev: () => current.ply - 1, next: () => current.ply + 1, last: () => current.line.length };
document.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => go(target[b.dataset.go]()); });
addEventListener('keydown', e => {
  const action = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last' }[e.key];
  if (!action || !current?.line) return;
  e.preventDefault();
  go(target[action]());
});

$('flip').onclick = () => {
  board.toggleOrientation();
  $('evalbar').classList.toggle('flipped');
  [$('top').textContent, $('bottom').textContent] = [$('bottom').textContent, $('top').textContent];
};
$('back').onclick = () => window.history.back();
addEventListener('popstate', () => {
  current?.abort.abort();
  current = null;
  $('review').hidden = true;
  $('home').hidden = false;
  refresh();
});

const saved = localStorage.getItem('username');
if (saved) { $('username').value = saved; connect(saved); }

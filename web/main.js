import { Chess } from 'chess.js';
import { topMoves, scoreToText } from './src/engine.js';
import { retrieve } from './src/rag.js';
import { describe } from './src/analysis.js';

const LEVELS = {
  beginner: { depth: 1, timeMs: 300, cands: 6, blunder: 0.35 },
  casual: { depth: 2, timeMs: 800, cands: 5, blunder: 0.12 },
  club: { depth: 3, timeMs: 1800, cands: 4, blunder: 0 },
  strong: { depth: 5, timeMs: 3500, cands: 3, blunder: 0 },
};
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let game = new Chess();
let human = 'w';
let sel = null;
let targets = [];
let last = null;
let hint = null;
let busy = false;
let ai = null;

function think(fen, hist, levelKey) {
  const lv = LEVELS[levelKey];
  const t0 = performance.now();
  const info = describe(fen, hist);
  const cands = topMoves(fen, lv.depth, lv.cands, lv.timeMs);
  const knowledge = retrieve(info.query, 3, {
    sanHistory: hist,
    boostTypes: info.phase === 'endgame' ? ['endgame'] : info.phase === 'opening' ? ['opening', 'principle'] : ['tactic', 'principle'],
  });
  let choice = cands[0];
  if (cands.length > 1 && Math.random() < lv.blunder) {
    const pool = cands.slice(1).filter((c) => c.score > cands[0].score - 150);
    if (pool.length) choice = pool[Math.floor(Math.random() * pool.length)];
  }
  const lead = knowledge[0];
  const steps = [
    `Phase: ${info.phase}. ${info.notes.join('; ') || 'No immediate tactical flags.'}`,
    `Search reached depth ${cands[0].depth} and compared: ${cands.map((c) => `${c.san} (${scoreToText(c.score)})`).join(', ')}.`,
    lead ? `Relevant knowledge: ${lead.title}.` : 'No matching knowledge note.',
    `Chosen: ${choice.san}.`,
  ];
  return {
    move: choice,
    steps,
    retrieved: knowledge,
    candidates: cands,
    phase: info.phase,
    ms: Math.round(performance.now() - t0),
    reason: `${choice.san} scores ${scoreToText(choice.score)} for the side to move after a depth ${cands[0].depth} search${lead ? `, and the "${lead.title}" note fits this ${info.phase}` : ''}.`,
  };
}

function statusText() {
  if (game.isCheckmate()) return `Checkmate. ${game.turn() === 'w' ? 'Black' : 'White'} wins.`;
  if (game.isStalemate()) return 'Draw by stalemate.';
  if (game.isThreefoldRepetition()) return 'Draw by repetition.';
  if (game.isInsufficientMaterial()) return 'Draw, insufficient material.';
  if (game.isDraw()) return 'Draw.';
  return `${game.turn() === 'w' ? 'White' : 'Black'} to move${game.inCheck() ? ', in check' : ''}.`;
}

function render() {
  const board = game.board();
  const files = 'abcdefgh';
  const flip = human === 'b';
  let html = '';
  for (let vr = 0; vr < 8; vr++) {
    for (let vf = 0; vf < 8; vf++) {
      const r = flip ? 7 - vr : vr;
      const f = flip ? 7 - vf : vf;
      const name = files[f] + (8 - r);
      const p = board[r][f];
      const dark = (r + f) % 2 === 1;
      const cls = ['sq', dark ? 'dk' : 'lt'];
      if (last && (last.from === name || last.to === name)) cls.push('last');
      if (hint && (hint.from === name || hint.to === name)) cls.push('hint');
      if (sel === name) cls.push('sel');
      const isT = targets.includes(name);
      if (isT) cls.push(p ? 'cap' : 'tgt');
      const coord = (vf === 0 ? `<i class="rk">${8 - r}</i>` : '') + (vr === 7 ? `<i class="fl">${files[f]}</i>` : '');
      html += `<div class="${cls.join(' ')}" data-sq="${name}" role="button" aria-label="${name}${p ? ' ' + p.color + p.type : ''}">${coord}${p ? `<span class="pc ${p.color}">${GLYPH[p.type]}</span>` : ''}</div>`;
    }
  }
  $('board').innerHTML = html;
  const hist = game.history();
  $('status').textContent = busy ? 'The AI is thinking…' : statusText();
  let ml = '';
  for (let i = 0; i < hist.length; i += 2) ml += `<span class="pair"><b>${i / 2 + 1}.</b> ${esc(hist[i])} ${esc(hist[i + 1] || '')}</span>`;
  $('moves').innerHTML = ml || '<em>No moves yet. Click a piece, then a highlighted square.</em>';
  $('moves').scrollTop = 1e6;
  $('undo').disabled = busy || hist.length < 1;
  $('hintbtn').disabled = busy || game.isGameOver() || game.turn() !== human;
  renderBrain();
}

function renderBrain() {
  const el = $('brain');
  if (!ai) {
    el.innerHTML = '<h2>The AI\'s thought process</h2><p class="muted">Make a move. The AI will show how it read the position, which chess notes it retrieved, and the candidate moves it compared.</p>';
    return;
  }
  const max = Math.max(...ai.candidates.map((c) => Math.abs(c.score)), 100);
  el.innerHTML = `
    <h2>The AI's thought process</h2>
    <p class="played">Played <code>${esc(ai.move.san)}</code> <small>${esc(ai.phase)} · ${ai.ms} ms</small></p>
    <p>${esc(ai.reason)}</p>
    <ol class="steps">${ai.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <h3>Retrieved knowledge</h3>
    ${ai.retrieved.map((k, i) => `<details ${i === 0 ? 'open' : ''}><summary>${esc(k.title)} <span class="tag">${esc(k.type)}</span><span class="via">${esc(k.via)}</span></summary><p>${esc(k.text)}</p></details>`).join('')}
    <h3>Candidate moves</h3>
    ${ai.candidates.map((c) => `<div class="cand ${c.san === ai.move.san ? 'chosen' : ''}"><span class="san">${esc(c.san)}</span><div class="bar"><i style="width:${Math.max(4, 50 + (c.score / max) * 50)}%"></i></div><span class="ev">${esc(scoreToText(c.score))}</span></div>`).join('')}`;
}

function afterMove(m) {
  last = { from: m.from, to: m.to };
  sel = null;
  targets = [];
  hint = null;
  $('hinttxt').hidden = true;
}

function aiMove() {
  if (game.isGameOver()) return render();
  busy = true;
  render();
  setTimeout(() => {
    const res = think(game.fen(), game.history(), $('level').value);
    const m = game.move({ from: res.move.from, to: res.move.to, promotion: res.move.promotion });
    ai = res;
    busy = false;
    afterMove(m);
    render();
  }, 40);
}

function onSquare(name) {
  if (busy || game.isGameOver() || game.turn() !== human) return;
  if (sel && targets.includes(name)) {
    const m = game.move({ from: sel, to: name, promotion: 'q' });
    afterMove(m);
    render();
    aiMove();
    return;
  }
  const p = game.get(name);
  if (p && p.color === human) {
    sel = name;
    targets = game.moves({ square: name, verbose: true }).map((m) => m.to);
  } else {
    sel = null;
    targets = [];
  }
  render();
}

function newGame(color) {
  game = new Chess();
  human = color;
  sel = null; targets = []; last = null; hint = null; ai = null; busy = false;
  $('hinttxt').hidden = true;
  render();
  if (color === 'b') aiMove();
}

$('board').addEventListener('click', (e) => {
  const sq = e.target.closest('[data-sq]');
  if (sq) onSquare(sq.dataset.sq);
});
$('newbtn').addEventListener('click', () => newGame($('color').value));
$('color').addEventListener('change', () => newGame($('color').value));
$('undo').addEventListener('click', () => {
  if (busy) return;
  if (game.turn() === human) game.undo();
  game.undo();
  if (game.turn() !== human && game.history().length) game.undo();
  const h = game.history({ verbose: true });
  last = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
  sel = null; targets = []; hint = null; ai = null;
  $('hinttxt').hidden = true;
  render();
});
$('hintbtn').addEventListener('click', () => {
  if (busy || game.turn() !== human) return;
  $('hintbtn').disabled = true;
  setTimeout(() => {
    const r = think(game.fen(), game.history(), 'club');
    hint = { from: r.move.from, to: r.move.to };
    $('hinttxt').hidden = false;
    $('hinttxt').innerHTML = `<b>Coach suggests ${esc(r.move.san)}.</b> ${esc(r.reason)}`;
    render();
  }, 30);
});

render();
window.__chess = { get game() { return game; } };

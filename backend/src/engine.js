// Search engine: alpha-beta minimax over chess.js. Gives the LLM a tactically
// sound shortlist of candidate moves (LLMs alone often suggest illegal/blundering moves).
import { Chess } from 'chess.js';

const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// Piece-square bonuses (from White's view, rank 8 at top). Kept small & simple.
const PST = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
};

const MATE = 100000;

let deadline = Infinity;
let nodes = 0;
const TIMEOUT = Symbol('timeout');
function tick() {
  if ((++nodes & 511) === 0 && Date.now() > deadline) throw TIMEOUT;
}

/** Cheap static eval (material + piece-square) from White's view. Used at search leaves. */
function staticEval(chess) {
  let score = 0;
  const bd = chess._board; // 0x88 board (chess.js internal) — avoids allocating chess.board() arrays
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = bd[r * 16 + f];
      if (!sq) continue;
      const idx = sq.color === 'w' ? r * 8 + f : (7 - r) * 8 + f;
      const v = VALUE[sq.type] + PST[sq.type][idx];
      score += sq.color === 'w' ? v : -v;
    }
  }
  return score;
}

/** Full evaluation in centipawns from White's point of view (handles game-over states). */
export function evaluate(chess) {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? -MATE : MATE;
  if (chess.isDraw() || chess.isStalemate()) return 0;
  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq) continue;
      const idx = sq.color === 'w' ? r * 8 + f : (7 - r) * 8 + f;
      const v = VALUE[sq.type] + PST[sq.type][idx];
      score += sq.color === 'w' ? v : -v;
    }
  }
  return score;
}

// NOTE: the search uses chess.js *internal* move generation (_moves/_makeMove/_undoMove): it is ~25x
// faster than the public API because it skips SAN/check/mate string generation. chess.js is pinned
// to an exact version in package.json for this reason. Public API is used at the root & for game logic.
function orderInternal(moves) {
  for (const m of moves) {
    let s = 0;
    if (m.captured) s += 10 * VALUE[m.captured] - VALUE[m.piece];
    if (m.promotion) s += 800;
    m._s = s;
  }
  return moves.sort((a, b) => b._s - a._s);
}

// Quiescence search: keep resolving captures at the horizon so we never stop mid-exchange
// (the "horizon effect" that makes shallow searches hang pieces).
function qsearch(chess, alpha, beta, ply, qd) {
  tick();
  const stand = staticEval(chess);
  if (qd === 0) return stand;
  const white = chess.turn() === 'w';
  if (white) {
    if (stand >= beta) return stand;
    alpha = Math.max(alpha, stand);
  } else {
    if (stand <= alpha) return stand;
    beta = Math.min(beta, stand);
  }
  const caps = orderInternal(chess._moves({ legal: true }).filter((m) => m.captured || m.promotion));
  let best = stand;
  for (const m of caps) {
    chess._makeMove(m);
    const s = qsearch(chess, alpha, beta, ply + 1, qd - 1);
    chess._undoMove();
    if (white) {
      best = Math.max(best, s);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, s);
      beta = Math.min(beta, best);
    }
    if (beta <= alpha) break;
  }
  return best;
}

function alphabeta(chess, depth, alpha, beta, ply) {
  tick();
  if (depth === 0) {
    if (chess.inCheck()) depth = 1; // check extension: never stop in check (also detects mates)
    else return qsearch(chess, alpha, beta, ply, 4);
  }
  const moves = orderInternal(chess._moves({ legal: true }));
  if (moves.length === 0) {
    if (!chess.inCheck()) return 0; // stalemate
    return chess.turn() === 'w' ? -MATE + ply : MATE - ply; // checkmate: faster mates score higher
  }
  if (chess.turn() === 'w') {
    let best = -Infinity;
    for (const m of moves) {
      chess._makeMove(m);
      best = Math.max(best, alphabeta(chess, depth - 1, alpha, beta, ply + 1));
      chess._undoMove();
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const m of moves) {
    chess._makeMove(m);
    best = Math.min(best, alphabeta(chess, depth - 1, alpha, beta, ply + 1));
    chess._undoMove();
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

function rootOrder(moves) {
  return moves
    .map((m) => {
      let s = 0;
      if (m.captured) s += 10 * VALUE[m.captured] - VALUE[m.piece];
      if (m.promotion) s += 800;
      if (m.san.includes('+')) s += 50;
      return { m, s };
    })
    .sort((a, b) => b.s - a.s)
    .map((x) => x.m);
}

/**
 * Returns the best `n` moves for the side to move, each with a score from the
 * mover's perspective (positive = good for the mover), sorted best-first.
 * Uses iterative deepening up to `maxDepth` within `timeMs`; if time runs out
 * mid-iteration, the last fully-completed iteration is returned.
 */
export function topMoves(fen, maxDepth = 3, n = 5, timeMs = 4000) {
  const chess = new Chess(fen);
  const us = chess.turn();
  const sign = us === 'w' ? 1 : -1;
  let order = rootOrder(chess.moves({ verbose: true }));
  let best = order.map((m) => ({ m, score: 0 }));
  let reached = 0;
  deadline = Date.now() + timeMs;
  nodes = 0;

  for (let depth = 1; depth <= maxDepth; depth++) {
    const results = [];
    try {
      for (const m of order) {
        // Only the top-n matter: once we have n results, search the rest with a window that
        // cuts off anything that cannot enter the top-n.
        let alpha = -Infinity, beta = Infinity;
        if (results.length >= n) {
          const nth = results.slice().sort((a, b) => b.score - a.score)[n - 1].score; // mover perspective
          if (us === 'w') alpha = nth; else beta = -nth;
        }
        chess.move(m);
        const w = alphabeta(chess, depth - 1, alpha, beta, 1);
        chess.undo();
        results.push({ m, score: sign * w });
      }
    } catch (e) {
      if (e !== TIMEOUT) throw e;
      break; // abandon the unfinished iteration (the throwaway Chess instance is discarded)
    }
    results.sort((a, b) => b.score - a.score);
    best = results;
    reached = depth;
    order = results.map((r) => r.m); // best-first ordering for the next, deeper iteration
    if (results[0].score > MATE / 2) break; // forced mate found
  }

  return best.slice(0, n).map(({ m, score }) => ({
    san: m.san,
    uci: m.from + m.to + (m.promotion || ''),
    from: m.from,
    to: m.to,
    promotion: m.promotion,
    score,
    depth: reached,
  }));
}

export function scoreToText(cp) {
  if (cp > MATE / 2) return 'forced mate for the mover';
  if (cp < -MATE / 2) return 'getting mated';
  const pawns = (cp / 100).toFixed(2);
  return (cp >= 0 ? '+' : '') + pawns;
}

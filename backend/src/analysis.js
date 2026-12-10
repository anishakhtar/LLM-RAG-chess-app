// Turns a position into plain-language features. Used to (a) build the RAG query
// and (b) give the LLM a structured picture of the position.
import { Chess } from 'chess.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function materialBalance(chess) {
  let w = 0, b = 0, pieces = 0;
  for (const row of chess.board()) for (const sq of row) {
    if (!sq) continue;
    pieces++;
    if (sq.color === 'w') w += VAL[sq.type]; else b += VAL[sq.type];
  }
  return { white: w, black: b, diff: w - b, pieces };
}

export function phase(chess, fullMoves) {
  const m = materialBalance(chess);
  if (fullMoves <= 10 && m.pieces >= 28) return 'opening';
  if (m.white + m.black <= 26 || m.pieces <= 14) return 'endgame';
  return 'middlegame';
}

/** Pieces of `color` that are attacked and either undefended or attacked by a cheaper piece. */
function hanging(chess, color) {
  const fen = chess.fen().split(' ');
  const out = [];
  const board = chess.board();
  const opp = color === 'w' ? 'b' : 'w';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const sq = board[r][f];
    if (!sq || sq.color !== color || sq.type === 'k') continue;
    const name = 'abcdefgh'[f] + (8 - r);
    if (chess.isAttacked(name, opp)) {
      // is it defended? flip turn trick: ask if our own side attacks the square
      const defended = chess.isAttacked(name, color);
      if (!defended) out.push(`${sq.type.toUpperCase()}${name}`);
    }
  }
  return out;
}

export function describe(fen, sanHistory = []) {
  const chess = new Chess(fen);
  const fullMoves = Number(fen.split(' ')[5] || 1);
  const turn = chess.turn();
  const mat = materialBalance(chess);
  const ph = phase(chess, fullMoves);
  const notes = [];
  if (chess.inCheck()) notes.push('side to move is in check');
  const hw = hanging(chess, 'w');
  const hb = hanging(chess, 'b');
  if (hw.length) notes.push(`undefended white pieces under attack: ${hw.join(', ')}`);
  if (hb.length) notes.push(`undefended black pieces under attack: ${hb.join(', ')}`);
  if (Math.abs(mat.diff) >= 2) notes.push(`${mat.diff > 0 ? 'White' : 'Black'} is ahead by ${Math.abs(mat.diff)} points of material`);
  const legal = chess.moves({ verbose: true });
  const captures = legal.filter((m) => m.captured).length;
  const checks = legal.filter((m) => m.san.includes('+')).length;
  if (captures) notes.push(`${captures} captures available`);
  if (checks) notes.push(`${checks} checking moves available`);

  const queryParts = [ph];
  if (ph === 'opening') queryParts.push('opening development centre castle');
  if (ph === 'endgame') queryParts.push('endgame king pawn rook opposition');
  if (ph === 'middlegame') queryParts.push('middlegame plan king safety activity');
  if (chess.inCheck()) queryParts.push('check king safety mate');
  if (hw.length || hb.length) queryParts.push('hanging undefended capture trade material blunder');
  if (captures) queryParts.push('capture trade fork pin tactic');
  if (checks) queryParts.push('check mate attack discovered');
  if (Math.abs(mat.diff) >= 3) queryParts.push('material ahead trade pieces');

  return {
    turn: turn === 'w' ? 'White' : 'Black',
    moveNumber: fullMoves,
    phase: ph,
    material: mat,
    notes,
    legalCount: legal.length,
    query: queryParts.join(' '),
  };
}

export function asciiBoard(fen) {
  const chess = new Chess(fen);
  const rows = chess.board().map((row, i) => {
    const cells = row.map((sq) => (sq ? (sq.color === 'w' ? sq.type.toUpperCase() : sq.type) : '.')).join(' ');
    return `${8 - i}  ${cells}`;
  });
  return rows.join('\n') + '\n   a b c d e f g h';
}

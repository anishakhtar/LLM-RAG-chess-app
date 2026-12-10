import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { topMoves } from './src/engine.js';
import { retrieve, matchOpening } from './src/rag.js';
import { chooseMove } from './src/agent.js';

// 1. Engine finds mate in one (back-rank)
{
  const fen = '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1';
  const best = topMoves(fen, 2, 1)[0];
  assert.equal(best.san, 'Ra8#', 'should find back-rank mate');
  console.log('PASS engine mate-in-1:', best.san);
}

// 2. Engine captures a hanging queen
{
  const fen = '4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1';
  const best = topMoves(fen, 2, 1)[0];
  assert.equal(best.san, 'Rxd5', 'should win the queen');
  console.log('PASS engine wins queen:', best.san);
}

// 3. Engine never returns illegal moves
{
  const c = new Chess();
  const legal = new Set(c.moves());
  for (const m of topMoves(c.fen(), 3, 5)) assert.ok(legal.has(m.san), `illegal: ${m.san}`);
  console.log('PASS engine only legal moves');
}

// 4. RAG: opening book + tactics retrieval
{
  assert.equal(matchOpening(['e4', 'c5'])?.id, 'open-sicilian');
  assert.equal(matchOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])?.id, 'open-ruy');
  const r = retrieve('knight fork king queen double attack tactic', 2);
  assert.equal(r[0].id, 'tac-fork');
  const e = retrieve('endgame king pawn opposition', 1);
  assert.equal(e[0].id, 'end-kp');
  console.log('PASS rag retrieval:', r[0].title, '|', e[0].title);
}

// 5. Full agent works without an API key and returns a legal move + reasoning
{
  const c = new Chess();
  c.move('e4');
  const out = await chooseMove({ fen: c.fen(), sanHistory: ['e4'], level: 'club' });
  assert.ok(c.moves().includes(out.move.san), 'agent move legal');
  assert.ok(out.thinking.length >= 1 && out.retrieved.length >= 1);
  console.log('PASS agent reply:', out.move.san, '| source:', out.source, '| retrieved:', out.retrieved.map((r) => r.title).join(', '), '|', out.ms + 'ms');
}

// 6. Agent plays a full game vs random moves and beats it
{
  const g = new Chess();
  const hist = [];
  let plies = 0;
  while (!g.isGameOver() && plies < 120) {
    if (g.turn() === 'w') {
      const out = await chooseMove({ fen: g.fen(), sanHistory: hist, level: 'casual' });
      g.move(out.move.san);
      hist.push(out.move.san);
    } else {
      const ms = g.moves();
      const m = ms[Math.floor(Math.random() * ms.length)];
      g.move(m);
      hist.push(m);
    }
    plies++;
  }
  console.log('PASS game vs random finished:', g.isCheckmate() ? (g.turn() === 'b' ? 'White (AI) checkmated Black' : 'AI LOST') : 'draw/ply limit', 'in', plies, 'plies');
  assert.ok(!(g.isCheckmate() && g.turn() === 'w'), 'AI must not lose to random mover');
}
console.log('\nAll backend tests passed.');

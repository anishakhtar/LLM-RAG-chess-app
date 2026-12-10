// The agent pipeline:  analyze -> search (engine) -> retrieve (RAG) -> reason (LLM) -> validate -> move
import { Chess } from 'chess.js';
import { topMoves, scoreToText } from './engine.js';
import { retrieve } from './rag.js';
import { describe, asciiBoard } from './analysis.js';
import { askClaude, llmEnabled } from './llm.js';

export const LEVELS = {
  beginner: { depth: 1, timeMs: 800, candidates: 6, blunderChance: 0.35, label: 'Beginner' },
  casual: { depth: 2, timeMs: 1500, candidates: 5, blunderChance: 0.12, label: 'Casual' },
  club: { depth: 3, timeMs: 3500, candidates: 4, blunderChance: 0, label: 'Club player' },
  strong: { depth: 5, timeMs: 7000, candidates: 3, blunderChance: 0, label: 'Strong' },
};

function buildPrompt({ chess, fen, sanHistory, info, knowledge, cands, level }) {
  return `STRENGTH LEVEL: ${level.label}

POSITION (FEN): ${fen}
${asciiBoard(fen)}
Side to move: ${info.turn}   Move number: ${info.moveNumber}   Phase: ${info.phase}
Material (white/black points): ${info.material.white}/${info.material.black}
History (SAN): ${sanHistory.length ? sanHistory.join(' ') : '(start of game)'}
Analysis notes: ${info.notes.length ? info.notes.join('; ') : 'none'}

RETRIEVED KNOWLEDGE:
${knowledge.map((k) => `[${k.id}] ${k.title}: ${k.text}`).join('\n')}

CANDIDATES (evaluation is from ${info.turn}'s point of view, in pawns):
${cands.map((c, i) => `${i + 1}. ${c.san}   eval ${scoreToText(c.score)}`).join('\n')}

Choose the move now.`;
}

export async function chooseMove({ fen, sanHistory = [], level: levelKey = 'club' }) {
  const level = LEVELS[levelKey] || LEVELS.club;
  const chess = new Chess(fen);
  if (chess.isGameOver()) return { gameOver: true };

  const t0 = Date.now();
  const info = describe(fen, sanHistory);
  const cands = topMoves(fen, level.depth, level.candidates, level.timeMs);
  const knowledge = retrieve(info.query, 3, {
    sanHistory,
    boostTypes: info.phase === 'endgame' ? ['endgame'] : info.phase === 'opening' ? ['opening', 'principle'] : ['tactic', 'principle'],
  });

  // Choice from search alone (fallback & baseline)
  let choice = cands[0];
  // Lower levels sometimes play a human-like inferior move (never a losing blunder if a mate/queen is hanging)
  if (cands.length > 1 && Math.random() < level.blunderChance) {
    const pool = cands.slice(1).filter((c) => c.score > cands[0].score - 150);
    if (pool.length) choice = pool[Math.floor(Math.random() * pool.length)];
  }

  let thinking = [
    `Phase: ${info.phase}. ${info.notes.join('; ') || 'No immediate tactical flags.'}`,
    `Search (reached depth ${cands[0]?.depth ?? level.depth}) shortlist: ${cands.map((c) => `${c.san} (${scoreToText(c.score)})`).join(', ')}`,
    `Best by search: ${choice.san}.`,
  ];
  let explanation = `I played ${choice.san}, the move my search rated highest.`;
  let source = 'engine';
  let used = [];
  let llmError = null;

  if (llmEnabled()) {
    try {
      const out = await askClaude(buildPrompt({ chess, fen, sanHistory, info, knowledge, cands, level }));
      const picked = cands.find((c) => c.san === out.move) || cands.find((c) => c.san.replace(/[+#]/g, '') === String(out.move).replace(/[+#]/g, ''));
      if (picked) {
        choice = picked;
        thinking = Array.isArray(out.thinking) && out.thinking.length ? out.thinking : thinking;
        explanation = out.explanation || explanation;
        used = Array.isArray(out.knowledge_used) ? out.knowledge_used : [];
        source = 'llm+rag+engine';
      } else {
        llmError = 'LLM suggested a move outside the vetted candidates; used the engine choice.';
      }
    } catch (e) {
      llmError = e.message === 'no-api-key' ? null : `LLM error: ${e.message}`;
    }
  }

  return {
    move: { san: choice.san, from: choice.from, to: choice.to, promotion: choice.promotion },
    explanation,
    thinking,
    retrieved: knowledge.map((k) => ({ id: k.id, title: k.title, type: k.type, text: k.text, score: k.score, via: k.via, used: used.includes(k.id) })),
    candidates: cands.map((c) => ({ san: c.san, eval: scoreToText(c.score), cp: c.score })),
    phase: info.phase,
    source,
    llmError,
    ms: Date.now() - t0,
  };
}

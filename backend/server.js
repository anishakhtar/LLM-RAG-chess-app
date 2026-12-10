import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { Chess } from 'chess.js';
import { chooseMove, LEVELS } from './src/agent.js';
import { llmEnabled } from './src/llm.js';

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, llm: llmEnabled(), levels: Object.entries(LEVELS).map(([id, l]) => ({ id, label: l.label })) })
);

// body: { fen, history: ["e4","e5",...], level }
app.post('/api/move', async (req, res) => {
  const { fen, history = [], level = 'club' } = req.body || {};
  try {
    new Chess(fen); // validates the FEN (throws on garbage)
  } catch {
    return res.status(400).json({ error: 'Invalid FEN' });
  }
  if (!Array.isArray(history) || history.length > 600) return res.status(400).json({ error: 'Invalid history' });
  try {
    const result = await chooseMove({ fen, sanHistory: history.map(String), level });
    res.json(result);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'AI failed to choose a move' });
  }
});

// Same pipeline, used by the UI as a coach "hint" for the human.
app.post('/api/hint', async (req, res) => {
  const { fen, history = [] } = req.body || {};
  try {
    new Chess(fen);
  } catch {
    return res.status(400).json({ error: 'Invalid FEN' });
  }
  try {
    res.json(await chooseMove({ fen, sanHistory: history.map(String), level: 'strong' }));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Hint failed' });
  }
});

const PORT = process.env.PORT || 5001;
app.listen(PORT, () => console.log(`Chess AI backend on :${PORT}  (LLM ${llmEnabled() ? 'ON' : 'OFF - engine+RAG only'})`));

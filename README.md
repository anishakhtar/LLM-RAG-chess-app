# Chess AI — LLM + RAG + Search

Play chess against an AI that **thinks out loud**. Every move goes through this pipeline:

```
Human move ──► 1. ANALYZE   position features (phase, material, hanging pieces, checks)
               2. SEARCH    alpha-beta engine → top candidate moves + evaluations
               3. RETRIEVE  RAG: opening book + TF-IDF over chess knowledge (tactics, endgames, principles)
               4. REASON    Claude (LLM) picks ONE candidate, explains why, cites the notes it used
               5. VALIDATE  chess.js guarantees the move is legal → falls back to engine if LLM errs
               ──► AI move + explanation shown in the "thought process" panel
```

Why this design: an LLM alone invents illegal moves and blunders pieces. The engine keeps it
tactically safe, RAG grounds it in chess knowledge, and the LLM adds planning + human-style explanations.
**Without an API key the app still works** (engine + RAG, no LLM text).

## Run it (2 commands)

Needs Node.js 18+ (https://nodejs.org). From the project root folder:

```bash
npm run setup     # installs backend + frontend (once)
npm start         # starts API on :5001 and the website on :5173
```

Then open **http://localhost:5173** and drag a pawn (e2 → e4). The AI replies in about a second.
Optional: put `ANTHROPIC_API_KEY=sk-ant-...` in `backend/.env` to turn on Claude's written reasoning.

**Not working?** Check the terminal: you must see `Chess AI backend on :5001` AND `Local: http://localhost:5173/`.
Open the page at exactly that address (not by double-clicking index.html).

## Features
- Drag & drop board, play White or Black, 4 AI levels, undo, coach hint
- "AI's thought process": reasoning steps, retrieved knowledge cards (marked *used by LLM*), candidate-move bars
- Auto-queen promotion, check/mate/draw detection

## Project layout
```
backend/
  server.js            Express API  (POST /api/move, /api/hint, GET /api/health)
  src/engine.js        alpha-beta search + evaluation
  src/knowledge.js     RAG knowledge base (add more chunks here!)
  src/rag.js           TF-IDF retrieval + opening book
  src/analysis.js      position → features/RAG query
  src/llm.js           Claude call (JSON-structured output)
  src/agent.js         the pipeline above
frontend/src/App.jsx   React UI (react-chessboard + chess.js)
```

## Make it stronger (next steps)
1. **Stockfish**: replace `topMoves()` in `engine.js` with the `stockfish` npm package (UCI, MultiPV=5) — same interface, far stronger candidates.
2. **Better RAG**: embed knowledge with an embedding model and store in MongoDB Atlas Vector Search / pgvector; ingest opening books (ECO), annotated games, endgame tablebases.
3. **Multiplayer**: add Socket.io rooms so two humans (or human vs AI) play online; store games in MongoDB.
4. **Auth + ratings**: JWT login, Elo per user, game history & review.
5. **Post-game review**: send the PGN to the LLM for mistake-by-mistake commentary.

## Note on the search engine
`engine.js` uses chess.js *internal* move generation (`_moves/_makeMove/_undoMove`) because it is ~25x faster than the
public API (no SAN/check strings). chess.js is therefore **pinned to 1.4.0** in `backend/package.json` — keep it pinned.
Strength levels are depth + time budgets in `src/agent.js` (`LEVELS`).

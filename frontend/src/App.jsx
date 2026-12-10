import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';

const LEVELS = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'casual', label: 'Casual' },
  { id: 'club', label: 'Club player' },
  { id: 'strong', label: 'Strong' },
];

async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Request failed (${r.status})`);
  return r.json();
}

function statusText(g) {
  if (g.isCheckmate()) return `Checkmate — ${g.turn() === 'w' ? 'Black' : 'White'} wins`;
  if (g.isStalemate()) return 'Draw by stalemate';
  if (g.isThreefoldRepetition()) return 'Draw by repetition';
  if (g.isInsufficientMaterial()) return 'Draw — insufficient material';
  if (g.isDraw()) return 'Draw';
  return `${g.turn() === 'w' ? 'White' : 'Black'} to move${g.inCheck() ? ' — check!' : ''}`;
}

export default function App() {
  const game = useRef(new Chess());
  const [fen, setFen] = useState(game.current.fen());
  const [human, setHuman] = useState('w');
  const [level, setLevel] = useState('club');
  const [thinking, setThinking] = useState(false);
  const [ai, setAi] = useState(null); // last AI reply (reasoning, RAG, candidates)
  const [hint, setHint] = useState(null);
  const [error, setError] = useState('');
  const [llm, setLlm] = useState(null);
  const [lastMove, setLastMove] = useState(null);
  const busy = useRef(false);

  useEffect(() => {
    fetch('/api/health').then((r) => r.json()).then((d) => setLlm(d.llm)).catch(() => setError('AI backend is offline, so the AI cannot move. Open a second terminal, run `cd backend && npm install && npm start`, then refresh this page.'));
  }, []);

  const history = game.current.history();
  const over = game.current.isGameOver();
  const myTurn = game.current.turn() === human && !over;

  const sync = (move) => {
    setFen(game.current.fen());
    if (move) setLastMove({ from: move.from, to: move.to });
  };

  async function aiMove() {
    if (busy.current || game.current.isGameOver()) return;
    busy.current = true;
    setThinking(true);
    setError('');
    setHint(null);
    try {
      const res = await api('/api/move', { fen: game.current.fen(), history: game.current.history(), level });
      if (res.gameOver) return;
      const m = game.current.move({ from: res.move.from, to: res.move.to, promotion: res.move.promotion });
      setAi(res);
      sync(m);
    } catch (e) {
      setError(e.message === 'Failed to fetch' || /Request failed \(50[24]\)/.test(e.message) ? 'Cannot reach the AI backend (port 5001). Start it with `npm start` in /backend.' : e.message);
    } finally {
      busy.current = false;
      setThinking(false);
    }
  }

  function onDrop(from, to) {
    if (!myTurn || thinking) return false;
    let m;
    try {
      m = game.current.move({ from, to, promotion: 'q' }); // auto-queen
    } catch {
      return false;
    }
    sync(m);
    setHint(null);
    setTimeout(aiMove, 250);
    return true;
  }

  function newGame(color = human) {
    game.current = new Chess();
    setHuman(color);
    setAi(null);
    setHint(null);
    setError('');
    setLastMove(null);
    busy.current = false;
    setThinking(false);
    setFen(game.current.fen());
    if (color === 'b') setTimeout(aiMove, 300);
  }

  function undo() {
    if (thinking) return;
    // undo AI reply + my move
    const g = game.current;
    if (g.turn() === human) g.undo();
    g.undo();
    if (g.turn() !== human) g.undo();
    setAi(null);
    setHint(null);
    const h = g.history({ verbose: true });
    setLastMove(h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null);
    setFen(g.fen());
  }

  async function getHint() {
    if (!myTurn || thinking) return;
    try {
      setThinking(true);
      const res = await api('/api/hint', { fen: game.current.fen(), history: game.current.history() });
      setHint(res);
    } catch (e) {
      setError(e.message);
    } finally {
      setThinking(false);
    }
  }

  const squareStyles = useMemo(() => {
    const s = {};
    if (lastMove) {
      s[lastMove.from] = { background: 'rgba(255, 213, 79, 0.45)' };
      s[lastMove.to] = { background: 'rgba(255, 213, 79, 0.65)' };
    }
    if (hint) {
      s[hint.move.from] = { background: 'rgba(76, 175, 80, 0.55)' };
      s[hint.move.to] = { background: 'rgba(76, 175, 80, 0.75)' };
    }
    return s;
  }, [lastMove, hint]);

  const pairs = [];
  for (let i = 0; i < history.length; i += 2) pairs.push([history[i], history[i + 1]]);

  return (
    <div className="app">
      <header>
        <h1>♞ Chess AI <span>LLM + RAG + search</span></h1>
        <div className={`badge ${llm ? 'on' : 'off'}`}>
          {llm === null ? 'connecting…' : llm ? 'Claude LLM: ON' : 'Claude LLM: OFF (engine + RAG only)'}
        </div>
      </header>

      <main>
        <section className="left">
          <div className="boardwrap">
            <Chessboard
              position={fen}
              onPieceDrop={onDrop}
              boardOrientation={human === 'w' ? 'white' : 'black'}
              arePiecesDraggable={myTurn && !thinking}
              customSquareStyles={squareStyles}
              customDarkSquareStyle={{ backgroundColor: '#769656' }}
              customLightSquareStyle={{ backgroundColor: '#eeeed2' }}
              animationDuration={200}
            />
          </div>
          <div className="status">
            <strong>{statusText(game.current)}</strong>
            {thinking && <span className="thinking">🧠 AI is thinking…</span>}
          </div>
          {error && <div className="error">{error}</div>}

          <div className="controls">
            <label>Play as
              <select value={human} onChange={(e) => newGame(e.target.value)}>
                <option value="w">White</option>
                <option value="b">Black</option>
              </select>
            </label>
            <label>AI level
              <select value={level} onChange={(e) => setLevel(e.target.value)}>
                {LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </label>
            <button onClick={() => newGame()}>New game</button>
            <button onClick={undo} disabled={thinking || history.length < 1}>Undo</button>
            <button onClick={getHint} disabled={!myTurn || thinking}>💡 Hint</button>
          </div>

          <div className="moves">
            <h3>Moves</h3>
            <div className="movelist">
              {pairs.length === 0 && <em>No moves yet — drag a piece to start.</em>}
              {pairs.map((p, i) => (
                <span key={i} className="pair"><b>{i + 1}.</b> {p[0]} {p[1] || ''}</span>
              ))}
            </div>
          </div>
        </section>

        <aside className="right">
          <Brain title="AI's thought process" data={ai} />
          {hint && (
            <div className="card hint">
              <h3>💡 Coach hint: <code>{hint.move.san}</code></h3>
              <p>{hint.explanation}</p>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}

function Brain({ title, data }) {
  if (!data) {
    return (
      <div className="card">
        <h3>{title}</h3>
        <p className="muted">Make a move. The AI will show how it analysed the position, which chess knowledge it retrieved (RAG), and the candidate moves it compared.</p>
      </div>
    );
  }
  const max = Math.max(...data.candidates.map((c) => Math.abs(c.cp)), 100);
  return (
    <>
      <div className="card">
        <h3>{title} <span className="tag">{data.source}</span></h3>
        <div className="played">Played <code>{data.move.san}</code> <small>({data.phase}, {data.ms} ms)</small></div>
        <p className="explain">{data.explanation}</p>
        <ol className="steps">{data.thinking.map((t, i) => <li key={i}>{t}</li>)}</ol>
        {data.llmError && <p className="warn">{data.llmError}</p>}
      </div>

      <div className="card">
        <h3>📚 Retrieved knowledge (RAG)</h3>
        {data.retrieved.map((k) => (
          <details key={k.id} open={k.used}>
            <summary>
              {k.title} <span className={`tag t-${k.type}`}>{k.type}</span>
              {k.used && <span className="tag used">used by LLM</span>}
              <span className="score">{k.via}</span>
            </summary>
            <p>{k.text}</p>
          </details>
        ))}
      </div>

      <div className="card">
        <h3>🔍 Candidate moves (search)</h3>
        {data.candidates.map((c) => (
          <div key={c.san} className={`cand ${c.san === data.move.san ? 'chosen' : ''}`}>
            <span className="san">{c.san}</span>
            <div className="bar"><i style={{ width: `${Math.max(4, 50 + (c.cp / max) * 50)}%` }} /></div>
            <span className="ev">{c.eval}</span>
          </div>
        ))}
      </div>
    </>
  );
}

// Lightweight RAG: TF-IDF + cosine similarity over the knowledge chunks, plus an
// exact opening-book lookup keyed on the SAN move prefix. No external service needed.
// To upgrade: swap `retrieve` for an embedding model + vector DB (Pinecone, pgvector, Atlas Vector Search).
import { KNOWLEDGE } from './knowledge.js';

const STOP = new Set('the a an and or of to in on for with is are be it that this as at by from your you can not do does when if then than into one each its'.split(' '));

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#=]+/g, ' ')
    .split(' ')
    .filter((t) => t && !STOP.has(t));
}

const docs = KNOWLEDGE.map((d) => ({ ...d, tokens: tokenize(`${d.title} ${d.tags || ''} ${d.text}`) }));

const df = new Map();
for (const d of docs) for (const t of new Set(d.tokens)) df.set(t, (df.get(t) || 0) + 1);
const N = docs.length;
const idf = (t) => Math.log(1 + N / (1 + (df.get(t) || 0)));

function vectorize(tokens) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  const v = new Map();
  let norm = 0;
  for (const [t, c] of tf) {
    const w = (1 + Math.log(c)) * idf(t);
    v.set(t, w);
    norm += w * w;
  }
  return { v, norm: Math.sqrt(norm) || 1 };
}

docs.forEach((d) => (d.vec = vectorize(d.tokens)));

function cosine(a, b) {
  let dot = 0;
  for (const [t, w] of a.v) if (b.v.has(t)) dot += w * b.v.get(t);
  return dot / (a.norm * b.norm);
}

/** Opening-book lookup: longest opening whose move prefix matches the game so far. */
export function matchOpening(sanHistory) {
  if (sanHistory.length === 0) return null;
  let full = null; // opening whose moves have all been played (longest wins)
  let partial = null; // game is a prefix of the opening (shortest = most general wins)
  for (const d of docs) {
    if (d.type !== 'opening' || !d.moves) continue;
    const n = Math.min(d.moves.length, sanHistory.length);
    if (!d.moves.slice(0, n).every((m, i) => m === sanHistory[i])) continue;
    if (d.moves.length <= sanHistory.length) {
      if (!full || d.moves.length > full.moves.length) full = d;
    } else if (sanHistory.length >= 2 && (!partial || d.moves.length < partial.moves.length)) {
      partial = d;
    }
  }
  return full || partial;
}

/**
 * Retrieve the top-k most relevant knowledge chunks for a free-text query.
 * `boostTypes` lets the caller favour e.g. endgame notes in the endgame phase.
 */
export function retrieve(query, k = 3, { boostTypes = [], sanHistory = [] } = {}) {
  const q = vectorize(tokenize(query));
  const scored = docs.map((d) => {
    let s = cosine(q, d.vec);
    if (boostTypes.includes(d.type)) s *= 1.35;
    return { d, s };
  });
  scored.sort((a, b) => b.s - a.s);

  const out = [];
  const book = matchOpening(sanHistory);
  if (book && sanHistory.length <= 12) out.push({ id: book.id, type: book.type, title: book.title, text: book.text, score: 1, via: 'opening-book' });

  for (const { d, s } of scored) {
    if (out.length >= k) break;
    if (s <= 0.01 || out.some((o) => o.id === d.id)) continue;
    out.push({ id: d.id, type: d.type, title: d.title, text: d.text, score: Number(s.toFixed(3)), via: 'tf-idf' });
  }
  return out;
}

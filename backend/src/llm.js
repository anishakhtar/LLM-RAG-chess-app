import Anthropic from '@anthropic-ai/sdk';

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
let client = null;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return client;
}

export const llmEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

const SYSTEM = `You are the "brain" of a chess-playing agent. You play ONE move per turn against a human.

You are given: the position (FEN + diagram), the move history, a structured analysis, knowledge notes retrieved from a chess knowledge base (RAG), and a shortlist of candidate moves from a search engine with evaluations.

Rules:
- You MUST choose exactly one move from the CANDIDATES list (it contains only legal moves, already vetted for tactics).
- Use the retrieved knowledge and the position to decide between candidates whose evaluations are close (within ~0.5 pawns). If one candidate is clearly best by evaluation (e.g. wins material, delivers mate, avoids losing material) pick it.
- Think step by step about: threats against you, your opponent's last move, your plan, and why the chosen move beats the alternatives.
- The persona's strength level is given; at lower levels you may prefer natural, human-like moves and explain in simpler words.

Reply with ONLY a JSON object, no markdown fences:
{"move":"<SAN exactly as in CANDIDATES>","thinking":["short reasoning step 1","step 2","step 3"],"explanation":"1-2 friendly sentences explaining the move to the human","knowledge_used":["id of retrieved notes you relied on"]}`;

export async function askClaude(prompt) {
  const c = getClient();
  if (!c) throw new Error('no-api-key');
  const res = await c.messages.create({
    model: MODEL,
    max_tokens: 800,
    system: SYSTEM,
    messages: [{ role: 'user', content: prompt }],
  });
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('bad-llm-output');
  return JSON.parse(match[0]);
}

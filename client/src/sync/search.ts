import { textOf } from './store'
import { inTrash, nodes, titleOf } from './tree'

export interface Hit {
  id: string
  snippet: string
}

const WORD = /[\p{L}\p{N}]/u

// 0 a whole word, 1 the start of a word, 2 inside a word, 3 no match, for the best place q is in text.
function fit(text: string, q: string): number {
  let best = 3
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) {
    const start = i === 0 || !WORD.test(text[i - 1])
    const end = i + q.length === text.length || !WORD.test(text[i + q.length])
    best = Math.min(best, start ? (end ? 0 : 1) : 2)
    if (best === 0) return 0
  }
  return best
}

// Title matches before text matches, whole word before word start before inside a word, then recent order.
export function search(
  query: string,
  { trash, checked, recent }: { trash: boolean; checked: boolean; recent: string[] },
): Hit[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const order = new Map(recent.map((id, i) => [id, i]))
  const hits: { id: string; snippet: string; rank: number; recency: number }[] = []
  for (const id of nodes().keys()) {
    if (!trash && inTrash(id)) continue
    const copy = textOf(id)
    const text = checked ? `${copy.text} ${copy.checked}` : copy.text
    const lower = text.toLowerCase()
    const title = fit(titleOf(id).toLowerCase(), q)
    const rank = title < 3 ? title : 3 + fit(lower, q)
    if (rank === 6) continue
    const at = lower.indexOf(q)
    const snippet = title < 3 ? text.slice(0, 80) : text.slice(Math.max(0, at - 30), at + 50)
    hits.push({ id, snippet, rank, recency: order.get(id) ?? recent.length })
  }
  return hits.sort((a, b) => a.rank - b.rank || a.recency - b.recency).map(({ id, snippet }) => ({ id, snippet }))
}

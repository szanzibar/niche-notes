import { textOf } from './store'
import { inTrash, nodes, titleOf } from './tree'

export interface Hit {
  id: string
  snippet: string
  inText: boolean
}

const WORD = /[\p{L}\p{N}]/u

// 0 a whole word, 1 the start of a word, 2 inside a word, 3 no match, for the best place q is in a title.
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

// Title matches before text matches, a title by how well it matches, then the most recently opened first.
export function search(
  query: string,
  { trash, checked, recent }: { trash: boolean; checked: boolean; recent: string[] },
): Hit[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  // Matches any case without lowercasing every note's text, which cost most of a search.
  const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
  const order = new Map(recent.map((id, i) => [id, i]))
  const hits: { id: string; snippet: string; rank: number; recency: number }[] = []
  for (const id of nodes().keys()) {
    if (!trash && inTrash(id)) continue
    const copy = textOf(id)
    const rank = fit(titleOf(id).toLowerCase(), q)
    let snippet = copy.text.slice(0, 80)
    if (rank === 3) {
      let at = copy.text.search(pattern)
      let text = copy.text
      if (at < 0 && checked) [at, text] = [copy.checked.search(pattern), copy.checked]
      if (at < 0) continue
      snippet = text.slice(Math.max(0, at - 30), at + 50)
    }
    hits.push({ id, snippet, rank, recency: order.get(id) ?? recent.length })
  }
  return hits.sort((a, b) => a.rank - b.rank || a.recency - b.recency).map(({ id, snippet, rank }) => ({ id, snippet, inText: rank === 3 }))
}

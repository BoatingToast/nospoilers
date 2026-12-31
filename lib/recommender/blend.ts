import type { FilmGraph } from './film-graph'

// A link is a row index, a pairwise ranking score in hundredths and a shared-fact mask.
export type BlendRow = [id: number, title: string, year: number, minutes: number | null, views: number, links: number[], facts: number[]]
export type Film = { id: number; title: string; year: number; minutes: number | null }
export type Pick = Film & { reasons: [string, string]; poster: string | null }
export type Mix = { seeds: [Film, Film]; picks: Pick[] }

const labels = ['director', 'writer', 'cast', 'composer', 'cinematographer', 'editor',
  'genre', 'studio', 'original language', 'country of origin', 'series', 'franchise', 'universe']

function normalize(s: string) {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

interface Evidence {
  score: number
  mask: number
  readers: boolean
}

function explain(edge: Evidence | undefined, seed: Film, film: Film) {
  if (!edge) return ''
  const shared = labels.filter((_, bit) => edge.mask & (1 << bit)).slice(0, 2)
  if (shared.length) return 'Shared ' + shared.join(' and ')
  if (edge.readers) return 'Linked by Wikipedia reading patterns'
  if (Math.abs(seed.year - film.year) <= 5) return 'Released within five years'
  return 'Learned film similarity'
}

export class BlendIndex {
  private readonly movies = new Map<number, Film>()
  private readonly titles: string[]
  private readonly byId = new Map<number, number>()

  private readonly rows: BlendRow[]
  private readonly graph: FilmGraph

  constructor(rows: BlendRow[], graph: FilmGraph) {
    this.rows = rows
    this.graph = graph
    this.titles = rows.map(([id, title, year, minutes], i) => {
      this.movies.set(id, { id, title, year, minutes })
      this.byId.set(id, i)
      return normalize(title)
    })
  }

  film(id: number) {
    return this.movies.get(id)
  }

  search(text: string) {
    const query = normalize(text)
    if (!query) return []
    const hits: { index: number; score: number }[] = []
    this.titles.forEach((title, index) => {
      if (!title.includes(query)) return
      const priority = title === query ? 3 : title.startsWith(query) ? 2 : title.includes(' ' + query) ? 1 : 0
      hits.push({ index, score: priority * 100 + Math.log1p(this.rows[index][4]) })
    })
    return hits.sort((a, b) => b.score - a.score).slice(0, 8).map(hit => this.movies.get(this.rows[hit.index][0])!)
  }

  // A title retrieved by one seed can still share credits with the other.
  // Check the full allowed facts, even outside the saved top 48 neighbours.
  private complete(seed: Set<number>, id: number, edge?: Evidence): Evidence | undefined {
    if (edge?.mask) return edge
    const facts = this.rows[this.byId.get(id)!][6]
    let mask = 0
    for (const fact of facts) {
      if (seed.has(fact)) mask |= 1 << (fact % 16)
    }
    if (!mask) return edge
    if (edge) return { ...edge, mask }
    // Language and country alone make weak evidence for a bridge.
    if (!(mask & ~768)) return undefined
    const score = mask & 63 ? .18 : mask & 64 ? .09 : .035
    return { score, mask, readers: false }
  }

  private evidence(id: number) {
    const edges = new Map<number, Evidence>()
    const links = this.rows[this.byId.get(id)!][5]
    for (let i = 0; i < links.length; i += 3) {
      const target = this.rows[links[i]][0]
      const relative = links[i + 1] / Math.max(1, links[1])
      const rank = 1 / Math.sqrt(1 + i / 12)
      edges.set(target, { score: .35 * relative + .25 * rank, mask: links[i + 2], readers: false })
    }
    const related = this.graph.links(id)
    related.forEach(({ id: target, strength, support }, rank) => {
      const edge = edges.get(target) ?? { score: 0, mask: 0, readers: false }
      edge.score += .4 * (strength / related[0].strength) / Math.sqrt(1 + rank / 8)
      edge.readers = Boolean(support & 3)
      edges.set(target, edge)
    })
    return edges
  }

  blend(first: number, second: number, balance: number, minutes: number, standalone: boolean, skip: Set<number>): Mix | null {
    const left = this.film(first)
    const right = this.film(second)
    if (!left || !right || first === second) return null
    const a = this.evidence(first)
    const b = this.evidence(second)
    const firstFacts = new Set(this.rows[this.byId.get(first)!][6])
    const secondFacts = new Set(this.rows[this.byId.get(second)!][6])
    const candidates = []
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      const film = this.film(id)
      if (!film || id === first || id === second || skip.has(id) || film.year > new Date().getFullYear()) continue
      if (minutes && (!film.minutes || film.minutes > minutes)) continue
      const l = this.complete(firstFacts, id, a.get(id))
      const r = this.complete(secondFacts, id, b.get(id))
      if (standalone && (((l?.mask ?? 0) | (r?.mask ?? 0)) >> 10)) continue
      const x = (l?.score ?? 0) * (100 - balance) / 50
      const y = (r?.score ?? 0) * balance / 50
      // Reward two independent paths, even when neither wins its own list.
      const score = x + y + 1.5 * Math.sqrt(x*y)
      candidates.push({ film, l, r, score, side: x > y ? 1 : -1 })
    }
    const picks: Pick[] = []
    let bias = 0
    // Greedy re-ranking keeps a single filmmaker or series from taking over.
    while (picks.length < 8 && candidates.length) {
      let best = 0
      let high = -Infinity
      candidates.forEach(({ film, score, side }, index) => {
        const near = this.rows[this.byId.get(film.id)!][5]
        let penalty = 1
        for (let i = 0; i < near.length; i += 3) {
          if (picks.some(pick => pick.id === this.rows[near[i]][0])) {
            penalty *= near[i+2] >> 10 ? .25 : i < 15 ? .68 : .94
          }
        }
        if (Math.abs(bias + side) > 1) penalty *= .65
        if (score * penalty > high) {
          best = index
          high = score * penalty
        }
      })
      const { film, l, r, side } = candidates.splice(best, 1)[0]
      bias += side
      picks.push({ ...film, reasons: [explain(l, left, film), explain(r, right, film)], poster: null })
    }
    return { seeds: [left, right], picks }
  }
}

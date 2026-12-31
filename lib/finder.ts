// Server-only retrieval. Results intentionally have no plot, keyword or generated prose.
export type MovieRow = [
  id: number, title: string, year: number, views: number, start: number, length: number,
  counts: number[], credits: number[], related: number[],
]
export type SceneData = { terms: string[]; movies: MovieRow[]; sources: [number, string, number][] }
export type FoundFilm = {
  id: number; title: string; year: number; clues: string[]; poster: string | null; source: string | null
}
export type FinderResult = { matches: FoundFilm[]; uncertain: boolean; semantic: boolean }

const stop = new Set(('i me my we you he she it them him her they us his their its their our this that the a an in for to by of or on with at from ' +
  'is be been has had have do did does can could would will should am was were are being as but about after if so and then when before which ' +
  'movie movies film films looking find trying remember forget forgot title name called think maybe like where whats what how who something ' +
  'some one there guy man woman gets got goes go girl boy people part really scene saw watched pretty sure kind know anyone back old new very into ' +
  'out up down off just all some seem seems around thing things help please also ends end starts beginning him herself himself not no dont doesnt').split(' '))

export function words(input: string) {
  return input.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[a-z0-9]{2,}/g) ?? []
}

export function wordPieces(input: string, vocab: Map<string, number>) {
  const plain = input.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '')
  const tokens = plain.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s]/gu) ?? []
  const ids = [101]
  for (const token of tokens) {
    const pieces: number[] = []
    if (token.length > 100) {
      ids.push(100)
      continue
    }
    let start = 0
    while (start < token.length) {
      const previous = start
      let end = token.length
      for (; end > start; end--) {
        const id = vocab.get((start ? '##' : '') + token.slice(start, end))
        if (id === undefined) continue
        pieces.push(id)
        start = end
        break
      }
      if (start === previous) break
    }
    if (start !== token.length) ids.push(100)
    else ids.push(...pieces)
    if (ids.length >= 127) break
  }
  return [...ids.slice(0, 127), 102]
}

function variants(word: string) {
  const forms = [word]
  if (word.endsWith('ies')) forms.push(word.slice(0, -3) + 'y')
  if (word.length > 4 && word.endsWith('s')) forms.push(word.slice(0, -1))
  else forms.push(word + 's')
  for (const suffix of ['ing', 'ed', 'es']) {
    if (word.length >= suffix.length + 3 && word.endsWith(suffix)) {
      const base = word.slice(0, -suffix.length)
      forms.push(base, base+'e', base.replace(/(.)\1$/, '$1'))
    }
  }
  return [...new Set(forms)]
}

export function parseIndex(bytes: Buffer) {
  const size = bytes.readUInt32LE(0)
  const data: SceneData = JSON.parse(bytes.toString('utf8', 4, 4+size))
  const vectors = new Int8Array(bytes.buffer, bytes.byteOffset + 4 + size, bytes.length - 4 - size)
  if (vectors.length !== data.movies.reduce((sum, row) => sum + row[5] * 384, 0)) throw new Error('Invalid scene vectors')
  return new SceneIndex(data, vectors)
}

export class SceneIndex {
  private readonly data: SceneData
  private readonly vectors: Int8Array
  private readonly ids = new Map<string, number>()
  private readonly pages = new Map<number, string>()
  private readonly postings: number[][]
  private readonly titles: string[] = []

  constructor(data: SceneData, vectors: Int8Array) {
    this.data = data
    this.vectors = vectors
    this.postings = data.terms.map((word, i) => {
      this.ids.set(word, i)
      return []
    })
    for (const [id, page, revision] of data.sources) {
      this.pages.set(id, revision ? 'https://en.wikipedia.org/w/index.php?oldid=' + revision :
        'https://en.wikipedia.org/wiki/' + encodeURIComponent(page.replaceAll(' ', '_')))
    }
    data.movies.forEach(([, title, , , , , counts, credits, related], row) => {
      this.titles.push(words(title).join(' '))
      // Store film row + field strength in one integer per posting.
      for (const value of counts) this.postings[value >> 4].push(row*32 + (value & 15))
      for (const term of related) this.postings[term].push(row*32 + 16)
      for (const term of credits) this.postings[term].push(row*32 + 17)
    })
  }

  search(text: string, vector: Float32Array | null, year = 0, exclude: number[] = []): FinderResult {
    const movies = this.data.movies
    const blocked = new Set(exclude)
    const tokens = words(text)
    const phrase = tokens.join(' ')
    const clues = [...new Set(tokens.filter(token => !stop.has(token) && !/^(19|20)\d\d$/.test(token)))].slice(0, 48)
    const lexical = new Float32Array(movies.length)
    const matches = new Map<number, string[]>()
    const best = new Float32Array(movies.length)
    const inferred = text.match(/\b(?:from|released in|came out in|around) (19\d\d|20\d\d)\b/i)
    const date = year || Number(inferred?.[1] ?? 0)
    for (const clue of clues) {
      const forms = variants(clue)
      const terms = forms.map(form => this.ids.get(form)).filter((id): id is number => id !== undefined)
      const frequency = terms.reduce((n, id) => n + this.postings[id].length, 0)
      const rarity = Math.min(6, Math.max(.5, Math.log((movies.length+1)/(1+frequency))))
      for (const term of terms) {
        for (const code of this.postings[term]) {
          const index = code >> 5
          const field = code & 31
          const evidence = field === 17 ? 1.3 : field === 16 ? .55 : 1.8 * field / (.8 + field + movies[index][6].length/160)
          const strength = rarity * evidence * (this.data.terms[term] === clue ? 1 : .84)
          if (!best[index]) {
            const found = matches.get(index) ?? []
            found.push(clue)
            matches.set(index, found)
          }
          if (strength > best[index]) {
            lexical[index] += strength - best[index]
            best[index] = strength
          }
        }
      }
      best.fill(0)
    }
    const ranking = []
    const currentYear = new Date().getFullYear()
    for (let i = 0; i < movies.length; i++) {
      const [id, title, released, views, offset, length] = movies[i]
      if (blocked.has(id) || released > currentYear) continue
      let similarity = 0
      if (vector) {
        for (let scene = offset; scene < offset+length; scene++) {
          let dot = 0
          const start = scene*384
          for (let j = 0; j < 384; j++) dot += vector[j] * this.vectors[start+j]
          similarity = Math.max(similarity, dot/127)
        }
      }
      const exact = phrase && this.titles[i] === phrase
      if (!exact && similarity < .31 && !lexical[i]) continue
      if (!exact && !clues.length) continue
      const hits = matches.get(i) ?? []
      const overlap = lexical[i] / Math.sqrt(Math.max(1, clues.length))
      const neural = Math.max(0, similarity-.2) * 18
      const yearSignal = date ? Math.max(-2.5, 3 - Math.abs(released-date)*.75) : 0
      const popularity = Math.min(1, Math.log1p(views)/14)
      // Pairwise weights fitted on noisy plot fragments. Those are much
      // more literal than human memories, so interpolate with the original
      // semantic scorer and a bounded prior for commonly remembered titles.
      const coverage = hits.length / Math.max(1, clues.length)
      const learned = 1.5613 * overlap + .2119 * neural + 8.4348 * coverage
      const memory = .39 * overlap + .42 * neural + 12 * popularity
      const score = (exact ? 24 : 0) + .39 * learned + memory + yearSignal
      ranking.push({ id, title, year: released, score, clues: hits.slice(0, 6), similarity })
    }
    ranking.sort((a, b) => b.score - a.score || a.id - b.id)
    const top = ranking[0]
    const uncertain = !top || top.score < 16 || top.score - (ranking[1]?.score ?? 0) < 1.25
    return {
      uncertain, semantic: Boolean(vector),
      matches: ranking.filter(item => item.score >= 9).slice(0, 6).map(({ id, title, year, clues }) => ({
        id, title, year, clues, poster: null, source: this.pages.get(id) ?? null,
      })),
    }
  }
}

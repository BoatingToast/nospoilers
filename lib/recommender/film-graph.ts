/**
 * Reads the film graph built by ml/film_graph: which films lead to which,
 * learned from public reading behaviour and open film facts.
 */

export const LINK_CLICKS = 1
export const LINK_READERS = 2
export const LINK_FACTS = 4

export interface FilmLink {
  id: number
  /** Blended strength on the scale the ranking weights were chosen for. */
  strength: number
  /** Which kinds of evidence support the link, as LINK_ bits. */
  support: number
}

export interface GraphManifest {
  format: number
  version: string
  films: number
  neighbours: number
  scale: number
  sha256: string
}

export class FilmGraph {
  readonly version: string
  private readonly ids: Uint32Array
  private readonly linked: Uint16Array
  private readonly weights: Uint8Array
  private readonly flags: Uint8Array
  private readonly width: number
  private readonly scale: number
  private readonly rows: Map<number, number>

  private constructor(manifest: Pick<GraphManifest, 'version' | 'films' | 'neighbours' | 'scale'>, bytes: ArrayBuffer) {
    const { films, neighbours: width } = manifest
    const cells = films * width
    this.version = manifest.version
    this.width = width
    this.scale = manifest.scale
    this.ids = new Uint32Array(bytes, 0, films)
    this.linked = new Uint16Array(bytes, films * 4, cells)
    this.weights = new Uint8Array(bytes, films * 4 + cells * 2, cells)
    this.flags = new Uint8Array(bytes, films * 4 + cells * 3, cells)
    this.rows = new Map(Array.from(this.ids, (id, row) => [id, row]))
  }

  static readonly empty = new FilmGraph({ version: 'none', films: 0, neighbours: 0, scale: 0 }, new ArrayBuffer(0))

  static parse(manifest: GraphManifest, payload: Uint8Array): FilmGraph {
    if (manifest.format !== 1) throw new Error(`Unsupported film graph format ${manifest.format}`)
    if (payload.byteLength !== manifest.films * (4 + manifest.neighbours * 4)) {
      throw new Error('Film graph size does not match its manifest')
    }
    // Copy so the typed arrays are aligned whatever offset the buffer starts at.
    return new FilmGraph(manifest, new Uint8Array(payload).buffer)
  }

  get size() { return this.ids.length }

  has(id: number) { return this.rows.has(id) }

  /** Films this one leads to, strongest first. */
  links(id: number): FilmLink[] {
    const row = this.rows.get(id)
    if (row === undefined) return []
    const links: FilmLink[] = []
    for (let cell = row * this.width; cell < (row + 1) * this.width && this.weights[cell] > 0; cell++) {
      links.push({ id: this.ids[this.linked[cell]], strength: this.weights[cell] / 255 * this.scale, support: this.flags[cell] })
    }
    return links
  }
}

import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { FilmGraph, type GraphManifest } from '@/lib/recommender/film-graph'

const FOLDER = path.join(process.cwd(), 'data', 'film-graph')
let loading: Promise<FilmGraph> | undefined

async function load(): Promise<FilmGraph> {
  const [manifest, compressed] = await Promise.all([
    readFile(path.join(FOLDER, 'manifest.json'), 'utf8').then(text => JSON.parse(text) as GraphManifest),
    readFile(path.join(FOLDER, 'graph.bin.gz')),
  ])
  const payload = await promisify(gunzip)(compressed)
  if (createHash('sha256').update(payload).digest('hex') !== manifest.sha256) throw new Error('Film graph checksum mismatch')
  return FilmGraph.parse(manifest, payload)
}

/**
 * The film graph, read once per server instance. Recommendations still work
 * without it, so a missing or damaged file is logged instead of thrown.
 */
export function getFilmGraph(): Promise<FilmGraph> {
  loading ??= load().catch(error => {
    console.error('[film-graph]', error instanceof Error ? error.message : 'Unknown error')
    return FilmGraph.empty
  })
  return loading
}

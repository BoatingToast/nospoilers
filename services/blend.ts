import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { BlendIndex } from '@/lib/recommender/blend'
import { getFilmGraph } from './film-graph'

let loading: Promise<BlendIndex> | undefined

async function load() {
  const [data, graph] = await Promise.all([
    readFile(path.join(process.cwd(), 'data', 'film-graph', 'blend.json.gz')).then(promisify(gunzip)),
    getFilmGraph(),
  ])
  return new BlendIndex(JSON.parse(data.toString()), graph)
}

export function getBlendIndex() {
  loading ??= load().catch(error => {
    loading = undefined
    throw error
  })
  return loading
}

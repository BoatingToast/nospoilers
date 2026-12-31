import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import * as ort from 'onnxruntime-web'
import { parseIndex, wordPieces, type SceneIndex } from '@/lib/finder'

const folder = path.join(process.cwd(), 'data', 'finder')
let index: Promise<SceneIndex> | undefined
let version = 0
let encoder: ReturnType<typeof openEncoder> | undefined

async function openEncoder() {
  ort.env.wasm.numThreads = 1
  const [model, words] = await Promise.all([
    readFile(path.join(folder, 'minilm.onnx')),
    readFile(path.join(folder, 'vocab.json'), 'utf8'),
  ])
  const vocab = new Map((JSON.parse(words) as string[]).map((term, i) => [term, i]))
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] })
  return { session, vocab }
}

async function encode(text: string) {
  encoder ??= openEncoder()
  const { session, vocab } = await encoder
  const ids = wordPieces(text, vocab)
  const tensor = (values: number[]) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
  const output = await session.run({
    input_ids: tensor(ids),
    attention_mask: tensor(ids.map(() => 1)),
    token_type_ids: tensor(ids.map(() => 0)),
  })
  const states = output.last_hidden_state.data as Float32Array
  const vector = new Float32Array(384)
  for (let i = 0; i < states.length; i++) vector[i%384] += states[i]
  const norm = Math.hypot(...vector)
  return vector.map(value => value / (norm || 1))
}

export async function identify(text: string, year: number, excluded: number[]) {
  const catalogFile = path.join(folder, 'scenes.gz')
  const revision = (await stat(catalogFile)).mtimeMs
  if (!index || revision !== version) {
    version = revision
    index = readFile(catalogFile).then(promisify(gunzip)).then(parseIndex).catch(error => {
      index = undefined
      throw error
    })
  }
  const [catalog, vector] = await Promise.all([index, encode(text).catch(() => {
    encoder = undefined
    return null
  })])
  return catalog.search(text, vector, year, excluded)
}

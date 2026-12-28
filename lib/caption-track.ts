export type Cue = { start: number; end: number; text: string }

function seconds(value: string) {
  const parts = value.split(':').map(Number)
  return parts.reduce((total, part) => total * 60 + part, 0)
}

// Accept plain cue text and optional WebVTT cue identifiers. Render only text.
export function parseCaptions(source: string): Cue[] {
  if (source.length > 500000) throw new Error('Captions must be under 500,000 characters.')
  const blocks = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/)
  if (blocks.shift() !== 'WEBVTT') throw new Error('Start the file with WEBVTT followed by a blank line.')
  const cues: Cue[] = []
  for (const block of blocks) {
    if (/^NOTE(?:\s|$)/.test(block)) continue
    const lines = block.split('\n')
    if (!lines[0].includes('-->')) lines.shift()
    const match = lines.shift()?.match(/^((?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3})\s+-->\s+((?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3})(?:[ \t].*)?$/)
    const invalid = new Error('Check caption ' + (cues.length + 1) + '. Use ordered timestamps and a line of text.')
    if (!match) throw invalid
    const start = seconds(match[1])
    const end = seconds(match[2])
    const text = lines.join('\n').replace(/<[^>]*>/g, '').trim()
    if (start < (cues.at(-1)?.start ?? 0) || !(end > start) || end > 14400 ||
        !text || text.length > 500 || text.includes('-->')) throw invalid
    cues.push({ start, end, text })
  }
  if (!cues.length) throw new Error('Add at least one caption.')
  return cues
}

export function reachedCaptions(cues: Cue[], reached: number) {
  return cues.filter(cue => cue.end <= reached)
}

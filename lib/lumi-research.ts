// Only canonical labels can enter a report. Never expose a raw request.
export const researchTopics = {
  original: 'Standalone or original stories',
  practical: 'Practical craft and effects',
  subtitles: 'Openness to subtitles or international films',
  audio: 'Prefers dubbed or subtitle-free options',
  'family-night': 'Family viewing',
  'date-night': 'Date night',
  'under-90': '90 minutes or less',
  'under-120': '91–120 minute ceiling',
  queue: 'Choosing from a watchlist',
  pair: 'Double features',
  faster: 'Faster pacing',
  lighter: 'Lighter tone',
  'avoid-horror': 'Avoiding horror',
  'avoid-intensity': 'Lower intensity',
  'big-worlds': 'World-building and scale',
  'character-focus': 'Character-driven films',
} as const

export type AudienceRow = { key: string; members: number }
export const minimumAudience = 20

export function publishTrends(rows: AudienceRow[], total: number, labels: Record<string, string>) {
  if (total < minimumAudience) return []
  return rows.filter(row => Object.hasOwn(labels, row.key) && row.members >= minimumAudience)
    .sort((a, b) => b.members - a.members || a.key.localeCompare(b.key))
    .map(row => ({
      label: labels[row.key],
      // Avoid disclosing small complements via percentages.
      share: total - row.members >= minimumAudience ? Math.round(20 * row.members / total) * 5 : null,
      audience: Math.floor(row.members / 10) * 10,
    }))
}

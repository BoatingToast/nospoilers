export const formats = {
  review: { name: 'Film review', summary: 'Give a verdict and tell us who will love it.', headings: ['First impressions', 'What stayed with me', 'Who I’d recommend it to'], cover: 'train' },
  list: { name: 'Watchlist', summary: 'Group films by mood and make a case for each.', headings: ['First pick', 'Second pick', 'Third pick'], cover: 'road' },
  diary: { name: 'Production diary', summary: 'Take readers behind a decision on set.', headings: ['The challenge', 'What we tried', 'What we learned'], cover: 'camera' },
  essay: { name: 'Essay', summary: 'Follow an idea wherever it takes you.', headings: [''], cover: 'theater' },
} as const
export const covers = {
  theater: 'A solitary viewer under a cinema projector beam',
  road: 'A winding road through the hills at sunset',
  camera: 'A filmmaker operating a camera in the woods',
  train: 'An elevated train in a city at dusk',
} as const
export type Format = keyof typeof formats
export type Cover = keyof typeof covers
export const formatKeys = Object.keys(formats) as Format[]
export const coverKeys = Object.keys(covers) as Cover[]
export type Section = { heading: string; body: string; spoiler: boolean; film: { id: number; title: string } | null }
export type Story = {
  title: string
  intro: string
  format: Format
  cover: Cover
  sections: Section[]
}
export type BlogCard = Omit<Story, 'sections'> & {
  id: string; username: string | null; published: string; minutes: number; spoilers: boolean
}
export type Article = BlogCard & Pick<Story, 'sections'>

export function section(heading = '', body = ''): Section {
  return { heading, body, spoiler: false, film: null }
}

export function newStory(format: Format): Story {
  return { format, title: '', intro: '', cover: formats[format].cover, sections: formats[format].headings.map(h => section(h)) }
}

export function wordCount(story: Story) {
  return [story.intro, ...story.sections.map(s => s.body)].join(' ').match(/\S+/g)?.length ?? 0
}

export function card(story: Story) {
  return {
    title: story.title, intro: story.intro, format: story.format, cover: story.cover,
    minutes: Math.max(1, Math.ceil(wordCount(story) / 220)),
    spoilers: story.sections.some(s => s.spoiler),
  }
}

export class BlogError extends Error {}

export function validPostId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(id)
}

export function readStory(value: unknown, publish: boolean): Story {
  function fields(o: unknown) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new BlogError('Invalid post.')
    return o as Record<string, unknown>
  }
  function field(value: unknown, max: number, label: string) {
    if (typeof value !== 'string' || value.length > max || value.includes('\0'))
      throw new BlogError(`Keep the ${label} within ${max} characters.`)
    return publish ? value.trim() : value
  }
  const data = fields(value)
  const { format, cover } = data
  if (typeof format !== 'string' || !Object.hasOwn(formats, format) ||
      typeof cover !== 'string' || !Object.hasOwn(covers, cover)) throw new BlogError('Choose a template and cover.')
  const title = field(data.title, 120, 'title')
  const intro = field(data.intro, 280, 'introduction')
  if (!Array.isArray(data.sections) || data.sections.length < 1 || data.sections.length > 20)
    throw new BlogError('Use between 1 and 20 sections.')
  const sections = data.sections.map((v, index) => {
    const s = fields(v)
    if (typeof s.spoiler !== 'boolean') throw new BlogError('Choose spoiler visibility.')
    const body = field(s.body, 8000, 'section')
    const heading = field(s.heading, 120, 'heading')
    if (publish && !body) throw new BlogError(`Write or remove section ${index + 1} before publishing.`)
    let film = null
    if (s.film !== null) {
      const movie = fields(s.film)
      const name = field(movie.title, 200, 'film title').trim()
      if (!name || typeof movie.id !== 'number' || !Number.isSafeInteger(movie.id) || movie.id <= 0 || movie.id > 2147483647)
        throw new BlogError('Choose a film from the catalog.')
      film = { id: movie.id, title: name }
    }
    return { heading, body, film, spoiler: s.spoiler }
  })
  if (publish && (!title || !intro)) throw new BlogError('Add a title and a spoiler-free introduction.')
  return { format: format as Format, cover: cover as Cover, title, intro, sections }
}

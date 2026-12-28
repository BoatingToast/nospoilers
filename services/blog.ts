import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { BlogError, card, readStory, validPostId, type Article, type BlogCard, type Format } from '@/lib/blog'

const byline = { select: { username: true } }
const issued = { id: true, author: byline, publication: true, publishedAt: true }

function publicArticle(row: Prisma.BlogPostGetPayload<{ select: typeof issued }>): Article {
  const story = readStory(row.publication, true)
  return { ...story, ...card(story), id: row.id, username: row.author.username, published: row.publishedAt!.toISOString() }
}

export async function publishedPosts(format: Format | undefined, page: number, query: string) {
  const where: Prisma.BlogPostWhereInput = {
    category: format, publishedAt: { not: null },
    ...(query && { OR: [
      { searchText: { contains: query, mode: 'insensitive' } },
      { author: { username: { contains: query, mode: 'insensitive' } } },
    ] }),
  }
  const posts = await prisma.blogPost.findMany({
    where, select: issued, orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
    skip: (page - 1) * 9, take: 10,
  })
  const cards: BlogCard[] = posts.slice(0, 9).map(row => {
    const { id, username, published, ...story } = publicArticle(row)
    return { id, username, published, ...card(story) }
  })
  return { cards, more: posts.length > 9 }
}

export async function publishedPost(id: string) {
  if (!validPostId(id)) return null
  const row = await prisma.blogPost.findFirst({ where: { id, publishedAt: { not: null } }, select: issued })
  return row ? publicArticle(row) : null
}

export async function myPosts(authorId: string, page: number) {
  const rows = await prisma.blogPost.findMany({
    where: { authorId }, select: { id: true, draft: true, publication: true, updatedAt: true, publishedAt: true },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * 12, take: 13,
  })
  return { more: rows.length > 12, posts: rows.slice(0, 12).map(row => ({
    ...card(readStory(row.draft, false)), id: row.id, updated: row.updatedAt.toISOString(),
    status: !row.publishedAt ? 'Draft' : JSON.stringify(row.draft) === JSON.stringify(row.publication) ? 'Published' : 'Unpublished edits',
    live: Boolean(row.publishedAt),
  })) }
}

export async function myPost(authorId: string, id: string) {
  if (!validPostId(id)) return null
  const row = await prisma.blogPost.findFirst({
    where: { authorId, id }, select: { revision: true, draft: true, publishedAt: true },
  })
  return row && { story: readStory(row.draft, false), revision: row.revision, published: row.publishedAt?.toISOString() ?? null }
}

// A draft save never changes the public snapshot. Compare-and-swap protects
// other tabs and prevents stale writers from recreating a deleted post.
export async function savePost(authorId: string, input: unknown) {
  if (!input || typeof input !== 'object') throw new BlogError('Invalid post.')
  const { id, revision, action, story } = input as Record<string, unknown>
  if (!validPostId(id) || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0 || revision >= 2147483647)
    throw new BlogError('Invalid post revision.')
  const where = { id, authorId, revision }
  if (action === 'delete') {
    return (await prisma.blogPost.deleteMany({ where })).count ? { removed: true } : null
  }
  if (action !== 'publish' && action !== 'draft' && action !== 'unpublish') throw new BlogError('Unknown action.')
  const publish = action === 'publish'
  const draft = readStory(story, publish)
  const data = {
    draft, revision: revision + 1,
    ...(publish ? { publication: draft, searchText: draft.title + " " + draft.intro, category: draft.format, publishedAt: new Date() } :
      action === 'unpublish' ? { publication: Prisma.DbNull, searchText: null, category: null, publishedAt: null } : {}),
  }
  return prisma.$transaction(async tx => {
    if (revision === 0) {
      if (action === 'unpublish') throw new BlogError('Choose a published post.')
      const result = await tx.blogPost.createMany({ data: [{ ...data, id, authorId }], skipDuplicates: true })
      if (!result.count) return null
    } else {
      const result = await tx.blogPost.updateMany({ where, data })
      if (!result.count) return null
    }
    return tx.blogPost.findUniqueOrThrow({ where: { id }, select: { revision: true, publishedAt: true } })
  })
}

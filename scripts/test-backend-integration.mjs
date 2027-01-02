import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const databaseUrl = process.env.DATABASE_URL
const base = process.env.BACKEND_TEST_BASE_URL ?? 'http://127.0.0.1:3000'
if (!databaseUrl || !['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) || new URL(databaseUrl).pathname !== '/nospoilers_test') {
  throw new Error('Use an isolated local nospoilers_test database for backend integration tests.')
}
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a local application server.')
const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
const prefix = `backend-${randomUUID().slice(0, 8)}`
const password = 'integration-test-password-123'
const userIds = []

function sessionClient() {
  const cookies = new Map()
  return async function request(path, { method = 'GET', body, form, expected = 200 } = {}) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        origin: base,
        cookie: Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; '),
        'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      },
      body: form ? new URLSearchParams(form) : body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';', 1)[0]
      const separator = pair.indexOf('=')
      cookies.set(pair.slice(0, separator), pair.slice(separator + 1))
    }
    const text = await response.text()
    if (expected !== null) assert.equal(response.status, expected, `${method} ${path}: ${text.slice(0, 200)}`)
    let data
    try { data = JSON.parse(text) } catch { data = text }
    return { status: response.status, data }
  }
}

async function createActor(name, register = false) {
  const username = `${prefix}-${name}`
  const email = `${username}@example.test`
  const request = sessionClient()
  const user = register
    ? (await request('/api/auth/register', { method: 'POST', expected: 201, body: { username, email, password } })).data.user
    : await db.user.create({ data: { username, email, password: await bcrypt.hash(password, 12), onboardingCompleted: true } })
  userIds.push(user.id)
  const { data: { csrfToken } } = await request('/api/auth/csrf')
  await request('/api/auth/callback/credentials', {
    method: 'POST', form: { email, password, csrfToken, callbackUrl: base, json: 'true' },
  })
  const { data: session } = await request('/api/auth/session')
  assert.equal(session.user.id, user.id)
  return { ...user, request, csrfToken }
}

try {
  const publicRequest = sessionClient()
  await publicRequest('/api/health')
  const viewer = await createActor('viewer', true)
  const author = await createActor('author')
  const other = await createActor('other')

  const research = '/api/lumi/research'
  const askLumi = () => viewer.request('/api/lumi', {
    method: 'POST', body: { text: 'Find sci-fi movies under two hours. No horror.' },
  })
  await publicRequest(research, { expected: 401 })
  const signals = () => db.lumiSignal.findMany({ where: { userId: viewer.id } })
  await askLumi()
  assert.equal((await signals()).length, 0)
  await viewer.request(research, { method: 'POST', body: { enabled: true } })
  await askLumi()
  await askLumi()
  const labels = (await signals()).map(signal => signal.key)
  assert.ok(labels.includes('want:sci-fi'))
  assert.ok(labels.includes('short:sci-fi'))
  assert.ok(!labels.includes('want:horror'))
  assert.equal(labels.length, new Set(labels).size)
  assert.deepEqual((await other.request(research)).data.labels, [])
  assert.deepEqual((await author.request('/api/audience/lumi')).data.groups, [])
  await viewer.request(research, { method: 'POST', body: { enabled: false } })
  assert.equal((await signals()).length, 0)
  await askLumi()
  assert.equal((await signals()).length, 0)
  console.log('PASS Lumi explicit consent, repeated signals, account isolation, group threshold and withdrawal')

  const radar = '/api/lumi/radar'
  const search = { action: 'save', brief: { tastes: ['sci-fi'], limit: 120 }, seen: [603] }
  const save = () => viewer.request(radar, { method: 'POST', body: search })
  assert.equal((await save()).data.state, 'saved')
  assert.equal((await save()).data.state, 'active')
  const rules = (await viewer.request(radar)).data
  assert.equal(rules.length, 1)
  const id = rules[0].id
  await other.request(radar, { method: 'POST', body: { id, action: 'delete' } })
  assert.deepEqual((await other.request(radar)).data, [])
  assert.equal((await viewer.request(radar)).data.length, 1)
  await viewer.request(radar, { method: 'POST', body: { id, action: 'pause' } })
  await viewer.request(radar, { method: 'POST', body: { id, action: 'check' }, expected: 404 })
  await viewer.request(radar, { method: 'POST', body: { id, action: 'delete' } })
  assert.deepEqual((await viewer.request(radar)).data, [])
  console.log('PASS Lumi Radar duplicate requests, ownership checks, pause and deletion')

  const postId = randomUUID()
  const story = {
    title: 'The first cut', intro: 'How we shot at night', format: 'diary', cover: 'camera',
    sections: [{ heading: 'Location', body: 'At the station.', spoiler: false, film: null }],
  }
  const editPost = (actor, action, revision, expected = 200, changes = {}) =>
    actor.request('/api/blog', { method: 'POST', expected, body: {
      id: postId, revision, action, story: { ...story, ...changes },
    } })
  await editPost({ request: publicRequest }, 'draft', 0, 401)
  await editPost(author, 'draft', 0)
  await editPost(other, 'publish', 1, 409)
  await editPost(author, 'publish', 1)
  await editPost(author, 'draft', 2, 200, { title: 'Unreleased revision' })
  const saved = await db.blogPost.findUniqueOrThrow({ where: { id: postId } })
  assert.equal(saved.publication.title, story.title)
  assert.equal(saved.draft.title, 'Unreleased revision')
  assert.equal(saved.searchText.includes('Unreleased'), false)
  await editPost(author, 'publish', 2, 409)
  await editPost(other, 'delete', 3, 409)
  await editPost(author, 'unpublish', 3)
  assert.equal((await db.blogPost.findUniqueOrThrow({ where: { id: postId } })).publication, null)
  await editPost(author, 'delete', 4)
  await editPost(author, 'draft', 4, 409)
  console.log('PASS blog ownership, public snapshots, private edits and stale writes')
  await viewer.request('/api/notifications/count')
  const { data: updated } = await viewer.request('/api/auth/session', {
    method: 'POST', body: { csrfToken: viewer.csrfToken, data: { onboardingCompleted: true, isAdmin: true, avatarUrl: 'https://example.test/forged' } },
  })
  assert.equal(updated.user.onboardingCompleted, false)
  assert.equal(updated.user.isAdmin, false)
  assert.equal(updated.user.image, null)
  console.log('PASS registration, credential sign-in, JWT-protected routes and server-owned claims')

  await db.movieRating.createMany({ data: [
    { userId: viewer.id, tmdbId: 603, title: 'The Matrix', score: 100, storytelling: 10, dnaMetadataVersion: 1 },
    { userId: viewer.id, tmdbId: 27205, title: 'Inception', score: 61, storytelling: 8, dnaMetadataVersion: 1 },
  ] })
  const { data: { stats } } = await viewer.request('/api/ratings?stats=true')
  assert.equal(stats.averageScore, 80.5)
  assert.equal(stats.averageSubRatings.storytelling, 9)
  assert.equal(stats.distribution['61-80'], 1)
  assert.equal(stats.perfectScores, 1)
  const { data: ratings } = await viewer.request('/api/ratings?page=bad&limit=-10')
  assert.equal(ratings.items.length, 2)
  console.log('PASS rating aggregates and malformed pagination')

  await db.userFollow.createMany({ data: [
    { followerId: viewer.id, followingId: author.id },
    { followerId: viewer.id, followingId: other.id },
  ] })
  await db.userPrivacy.create({ data: { userId: other.id, activity: 'friends' } })
  const event = await db.activityEvent.create({ data: { userId: author.id, type: 'rated_movie', data: {} } })
  const hidden = await db.activityEvent.create({ data: { userId: other.id, type: 'rated_movie', data: {} } })
  const { data: publicFeed } = await viewer.request('/api/activity/feed?limit=100')
  assert.deepEqual(publicFeed.feed.map(row => row.id), [event.id])
  const [userAId, userBId] = [viewer.id, other.id].sort()
  await db.friendship.create({ data: { userAId, userBId } })
  const { data: friendFeed } = await viewer.request('/api/activity/feed')
  assert.ok(friendFeed.feed.some(row => row.id === hidden.id))
  await db.tasteProfile.createMany({ data: [
    { userId: viewer.id, suspenseScore: 8 }, { userId: author.id, suspenseScore: 8 }, { userId: other.id, suspenseScore: 2 },
  ] })
  await db.userPreferences.createMany({ data: [viewer, author, other].map(user => ({
    userId: user.id, genres: user.id === other.id ? ['Comedy'] : ['Drama'],
    pacing: 'balanced', endings: 'bittersweet', storytelling: 'equal', tone: 'balanced', complexity: 5, plotTwists: 5,
  })) })
  for (const sort of ['newest', 'oldest', 'match', 'alpha']) {
    const { data: first } = await viewer.request(`/api/following?limit=1&sort=${sort}`)
    assert.equal(first.following.length, 1)
    assert.equal(first.hasMore, true)
    if (sort === 'match') {
      assert.equal(first.following[0].id, author.id)
      assert.equal(first.following[0].tasteMatch, 100)
    }
    const { data: second } = await viewer.request(`/api/following?limit=1&sort=${sort}&cursor=${encodeURIComponent(first.nextCursor)}`)
    assert.equal(second.following.length, 1, `second page for ${sort}`)
    assert.notEqual(first.following[0].id, second.following[0].id)
    assert.equal(second.hasMore, false)
  }
  const { data: friends } = await viewer.request('/api/friends?limit=1')
  assert.equal(friends.friends[0].id, other.id)
  console.log('PASS privacy-aware social feed and forward pagination for every sort')

  await db.onboardingMovie.create({ data: {
    userId: viewer.id, tmdbId: 603, title: 'The Matrix', genreIds: [28, 878], releaseDate: '1999-03-31',
  } })
  const { data: curated } = await viewer.request('/api/curated-recs')
  assert.equal(curated.nextFavorite?.tmdbId, 987650001)
  const { data: neutral } = await viewer.request('/api/curated-recs?intensity=5&runtime=5&adventure=5')
  assert.deepEqual(neutral, curated)
  await viewer.request('/api/recommendations/feedback', {
    method: 'POST', body: { recommendation: curated.nextFavorite, feedback: 'not_interested' },
  })
  const { data: refreshed } = await viewer.request('/api/curated-recs')
  assert.notEqual(refreshed.nextFavorite?.tmdbId, 987650001)
  assert.ok(!refreshed.weThinkYoudLike.some(movie => movie.tmdbId === 987650001))
  console.log('PASS default recommendation mood and immediate feedback exclusion with a warm catalog cache')

  const collection = await db.collection.create({ data: { userId: author.id, title: prefix } })
  await Promise.all([
    viewer.request(`/api/collections/${collection.id}/vote`, { method: 'POST', body: { voteType: 'upvote' } }),
    other.request(`/api/collections/${collection.id}/vote`, { method: 'POST', body: { voteType: 'downvote' } }),
    viewer.request(`/api/collections/${collection.id}/vote`, { method: 'POST', body: { voteType: 'upvote' } }),
  ])
  const analytics = await db.collectionAnalytics.findUniqueOrThrow({ where: { collectionId: collection.id } })
  assert.deepEqual([analytics.upvotes, analytics.downvotes, analytics.score], [1, 1, 0])
  console.log('PASS concurrent collection vote analytics')

  const movieId = 987654321
  const sameTimestamp = new Date()
  await db.spoilerZoneMembership.create({ data: { userId: viewer.id, tmdbId: movieId, movieTitle: prefix, lastSeenAt: new Date(0) } })
  const messages = await Promise.all(Array.from({ length: 5 }, (_, i) => db.spoilerZoneMessage.create({
    data: { userId: author.id, tmdbId: movieId, movieTitle: prefix, content: `Message ${i}`, createdAt: sameTimestamp },
  })))
  const { data: membership } = await viewer.request('/api/user/spoiler-zones')
  assert.equal(membership.find(row => row.tmdbId === movieId).unreadCount, 5)
  const { data: zones } = await publicRequest('/api/spoiler-zones/popular')
  assert.ok(zones.some(row => row.tmdbId === movieId))
  const received = new Set()
  let cursor = ''
  do {
    const { data: page } = await publicRequest(`/api/spoiler-zone/${movieId}/messages?limit=2${cursor ? `&cursor=${cursor}` : ''}`)
    for (const message of page.messages) { assert.ok(!received.has(message.id)); received.add(message.id) }
    cursor = page.hasMore ? page.nextCursor : ''
  } while (cursor)
  assert.equal(received.size, 5)
  const path = `/api/spoiler-zone/${movieId}/messages/${messages[0].id}/vote`
  await Promise.all([
    viewer.request(path, { method: 'POST', body: { type: 'upvote' } }),
    other.request(path, { method: 'POST', body: { type: 'downvote' } }),
  ])
  assert.equal((await db.spoilerZoneMessage.findUniqueOrThrow({ where: { id: messages[0].id } })).voteScore, 0)
  console.log('PASS batched zone membership queries, tied-timestamp pagination and concurrent message votes')
  // Password recovery atomically advances this counter. Both session consumers
  // must refuse the old cookie, including JWTs that predate the version claim.
  await viewer.request('/api/settings/notifications')
  await db.user.update({ where: { id: viewer.id }, data: { sessionVersion: { increment: 1 } } })
  await viewer.request('/api/settings/notifications', { expected: 401 })
  const revoked = await viewer.request('/api/auth/session')
  assert.ok(!revoked.data?.user)
  console.log('PASS session revocation for direct JWT routes and NextAuth sessions')
} finally {
  await db.spoilerZoneMessage.deleteMany({ where: { userId: { in: userIds } } })
  await db.user.deleteMany({ where: { id: { in: userIds } } })
  await db.$disconnect()
}

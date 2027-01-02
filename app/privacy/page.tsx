import Link from 'next/link'
import Footer from '@/components/landing/Footer'
import Logo from '@/components/ui/Logo'
import { publicPageMetadata } from '@/lib/seo'
import { USAGE_RETENTION_DAYS } from '@/lib/usage-events'

export const metadata = publicPageMetadata({
  title: 'Privacy',
  description: 'What NoSpoilers records when you use the website, why, and how to turn it off.',
  path: '/privacy',
})

const SECTIONS: Array<{ title: string; body: React.ReactNode }> = [
  { title: 'Your account', body: 'We store what you give us: your email, username, a hashed password, profile, preferences, ratings, watchlist, reviews, blog drafts and published posts, messages, and similar activity. It runs the features you use and your recommendations. We also study it in aggregate to understand what people enjoy.' },
  { title: 'Lumi and filmmaker research', body: 'Lumi keeps chat context in this tab. Recommendation feedback updates personal picks. Radar stores the filters you choose and recent matches until you delete the search. Saving tastes or a daily search is separate from optional audience research. If you opt in, we link broad request labels and genres of picks you respond to with your account for up to 90 days. Research records exclude chat text, film titles and movie IDs. Filmmakers see grouped trends supported by at least 20 participants. Open Taste memory in Lumi to inspect your labels or stop sharing and delete your contributions.' },
  { title: 'Usage analytics', body: (
    <>
      <p>To learn which films and features matter, we record:</p>
      <ul className="mt-3 list-disc space-y-2 pl-6">
        <li>Pages opened, time spent on them, and how far you scrolled</li>
        <li>Films, trailers, and streaming services you open</li>
        <li>Which recommendations appeared on your screen and why we picked them, so we can improve the picks</li>
        <li>Searches, except ones that look like an email address, link, or phone number</li>
        <li>The website that referred you, and campaign tags in the link</li>
        <li>Your country, device type, and browser name</li>
        <li>Page speed and the type of any error</li>
      </ul>
      <p className="mt-3">If you are signed in, this is linked to your account. We do not store your IP address with it, use advertising trackers, or set analytics cookies.</p>
    </>
  ) },
  { title: 'How long we keep it', body: `Usage analytics are deleted after ${USAGE_RETENTION_DAYS} days. Account content stays until you or we remove it.` },
  { title: 'Your choices', body: (
    <>
      Turn usage analytics off in <Link href="/settings/privacy" className="font-semibold text-ns-secondary-readable underline underline-offset-4">Privacy settings</Link>, which also deletes the usage history linked to your account. Without an account, turn on Global Privacy Control or Do Not Track in your browser and we record nothing.
    </>
  ) },
  { title: 'Services we rely on', body: 'NoSpoilers uses hosting, database, and file storage providers to operate. Film information comes from TMDB, with links between films from Wikidata and Wikipedia\'s public reading statistics. Trailers play from YouTube. Some features send your request to an AI provider to write a reply.' },
  { title: 'Contact', body: (
    <>
      To ask a question, or to request a copy or deletion of your data, email{' '}
      <a href="mailto:nospoilers641@gmail.com" className="font-semibold text-ns-secondary-readable underline underline-offset-4">nospoilers641@gmail.com</a>.
    </>
  ) },
]

export default function PrivacyPage() {
  return (
    <main className="min-h-dvh bg-ns-bg text-ns-text">
      <div className="mx-auto max-w-3xl px-4 pb-20 pt-24 sm:px-6 sm:pt-28">
        <Logo />
        <h1 className="mt-10 font-display text-4xl sm:text-5xl">Privacy.</h1>
        <p className="mt-4 text-base text-ns-muted">
          Last updated December 27, 2026. The Chrome extension has <Link href="/privacy/extension" className="font-semibold text-ns-secondary-readable underline underline-offset-4">its own policy</Link>.
        </p>
        <div className="mt-12 space-y-10">
          {SECTIONS.map(section => (
            <section key={section.title}>
              <h2 className="font-display text-2xl">{section.title}</h2>
              <div className="mt-3 text-lg leading-relaxed text-ns-muted">{section.body}</div>
            </section>
          ))}
        </div>
      </div>
      <Footer />
    </main>
  )
}

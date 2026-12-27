# Platform admin

`/admin` is the owner's workspace. The layout and reporting periods follow Ody's
admin. No Ody code is shared. Every page and API re-reads the administrator grant
from the database and also requires the exact allowlisted email.

| Page | Answers |
|---|---|
| `/admin` | Growth against the previous period, first-week activation, most wanted films |
| `/admin/members` | Member search with email, activity counts, and last active date |
| `/admin/behavior` | Pages, reading time, referrers, campaigns, devices, speed, errors |
| `/admin/searches` | Top searches and searches that found nothing |
| `/admin/titles` | Film demand ranking |
| `/admin/taste` | Genres, scores, decades, Movie DNA, response to recommendations |
| `/admin/market` | Worldwide film and series trends, risers, streaming, box office |
| `/admin/research` | The existing Audience Engine workspace |
| `/admin/learning` | Whether the learned ranking beats the shipped one |
| `/admin/data` | Collection health, stored record counts, CSV exports |

## Deploying

1. Run `npm run db:deploy` against the production database. It adds new tables
   only, and re-applies the owner's administrator grant. If the owner account does
   not exist yet, run `npm run admin:provision` (see `audience-engine.md`).
2. Deploy. Existing features do not depend on the migration. Until it runs, usage
   events are dropped and the new admin pages show an error.
3. Confirm `CRON_SECRET` and the TMDb credentials are set in production.
4. For the separate address, add `admin.nospoilers.xyz` as a domain on the same
   Vercel project, plus the DNS record Vercel shows if DNS is hosted elsewhere.
   Set `ADMIN_HOST` to use another name. Sign-in there is separate from the main
   site because the session cookie belongs to one hostname.

## Usage events

`lib/usage-events.ts` is the contract: event names and properties not listed there
are dropped by `/api/collect`. Paths are stored as route templates, so usernames
and invite codes are not recorded. Searches that look like an email address, link,
or phone number are discarded. IP addresses and user agents are not stored.

The visit ID lives in page memory, with no cookie or browser storage, so a full
reload starts a new visit and anonymous people cannot be counted across visits.
Global Privacy Control and Do Not Track are honored. Members can opt out in
Privacy settings, which also deletes their events. Events are deleted after 180
days. Update `/privacy` whenever the contract changes.

## Entertainment data

`/api/cron/collect-entertainment` runs daily at 06:00 UTC. It reads the TMDb
trending, popular, in-theaters, upcoming, on-air, and top-rated lists for films and
series, stores one snapshot per title per day, then refreshes full details (cast,
keywords, studios, budget, box office, US streaming) for the stalest titles within
a time budget. Films members rate or save are included.

TMDb limits how long its data may be cached, so snapshots are deleted after 180
days. Its free API is for non-commercial use: check whether NoSpoilers needs a
commercial agreement before Pro launches.

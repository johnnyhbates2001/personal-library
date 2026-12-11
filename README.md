# Folio

*Your books. Your stories.*

Folio is a small personal-library app for a two-person household. It's built to be
installed on an iPhone home screen. You scan a book's barcode and Folio looks up its
details, then you keep track of who owns it, what you're reading, what's Up Next and
what's on your wishlist.

## Contents

1. [Overview](#overview)
2. [Tech stack](#tech-stack)
3. [Prerequisites](#prerequisites)
4. [Install](#install)
5. [Run locally](#run-locally)
6. [Create the D1 database](#create-the-d1-database)
7. [Migrations](#migrations)
8. [Authentication and configuration](#authentication-and-configuration)
9. [Create the two accounts](#create-the-two-accounts)
10. [Deploy](#deploy)
11. [Install the PWA on iPhone](#install-the-pwa-on-iphone)
12. [Test barcode scanning](#test-barcode-scanning)
13. [Run the tests](#run-the-tests)
14. [Export your data](#export-your-data)
15. [Import from Goodreads or StoryGraph](#import-from-goodreads-or-storygraph)

Further notes: [project layout](#project-layout), [known limitations and deviations](#known-limitations-and-deviations).

## Overview

- **Household library.** Both people share one shelf. Each copy is marked *Mine*,
  *theirs* or *Ours*, so the library can be filtered by owner. Two copies of the same
  edition (one each) are allowed, but only when you ask for it.
- **Per-person reading.** Each person has their own status for a book (*Unread*,
  *Reading*, *Read*), their own 1–5 star rating, their own Up Next and their own wishlist. You can see your
  housemate's status, Up Next and wishlist, but only they can change them.
- **Paused and did not finish.** While reading, **Pause for now** puts a book down: it
  keeps your start date and page, and waits under *Paused* on Up Next until you carry
  on (moving your page or logging a session picks it up again). **Didn't finish**
  records when you stopped and the page you got to; it leaves Up Next, isn't counted
  as read anywhere (Year in Books, Literary DNA, challenges), and nudges Discover away
  from similar books. Pick and the map's "to read" lists skip both.
- **Re-reads.** On a book you've read, **Read it again** starts a new read and keeps
  the earlier one with its own dates and the rating you gave it then (choosing
  *Reading* on a book finished more than an hour ago does the same; sooner than that
  counts as putting a mistake right). The book page lists your earlier reads, and
  **Add an earlier read** records one from before Folio, dates and rating optional.
  Year in Books counts each read in the year it was finished, marked *again* on the
  cover wall. Changed your mind? **Not re-reading after all** puts the last read back.
- **Buddy reading.** When your housemate is reading a book too, its page says which
  page they're on and how far ahead or behind you they are.
- **Notes and quotes.** A book's page has a notebook: your thoughts, and favourite
  quotes with the page they're on. Your housemate can read your notes but only you
  can change them. They're in your export.
- **Author pages.** Tap an author's name on a book's page to see everything the
  household has by them (owned, wished for or read), who's read what, where they're
  from, and their other books from Open Library, each one tap from your wishlist.
- **Shared corrections.** Fixing a title, author or cover changes it for the whole
  household, and only for your household. The original details are kept, so a
  correction can be undone.
- **Scanning.** The camera reads EAN-13 barcodes on iPhone Safari using a bundled
  WebAssembly decoder. ISBN check digits are validated, and the same barcode isn't
  reported twice in a row. Folio warns you about books you already own and books on a
  wishlist. *Shelf mode* keeps the camera open so you can add many books in one go.
  You can always type an ISBN instead (10 or 13 digits).
- **Metadata.** Open Library is the main source and Google Books is an optional
  fallback. Lookups are cached in D1, so each ISBN is fetched from the outside world
  once. Covers are stored as URLs, not files. An ISBN identifies an *edition*. Folio
  only records the work an edition belongs to when Open Library says so; it never
  guesses.
- **Reading history.** You can mark a book read and rate it even if nobody in the
  household owns it (borrowed, from the library, read years ago). It stays off the
  shelf but counts in Year in Books and Discover. Removing the household's last copy
  of a book keeps what you've read and rated; only Up Next goes.
- **Up Next** holds books you own. A book leaves Up Next when you mark it read (or
  didn't finish it), and when the household's last copy is removed. Books you've
  paused are listed under it.
- **Series.** Folio finds each book's series and its number in it on Wikidata
  (free, no key), in the background. Goodreads imports bring the series from their
  titles, and you can set or fix a series in *Edit details*. A book's page shows the
  rest of its series, with **See all** for a page of the whole series (what you own,
  what you've read, and what's missing, each one tap from your wishlist). The Library
  can be sorted and grouped by series, and Discover
  suggests the next book in series you've been reading. Only numbered series are
  taken from Wikidata, so publisher lines and wider "universes" stay out.
- **Reading progress.** Optionally note the page you're on while reading; it shows
  on the book and on Up Next, and clears when you finish. Start and finish dates are
  recorded as you change status, and can be fixed by hand on the book's page (for a
  book read years ago, say). Once Folio knows your usual pace, a book you're reading
  shows when you'll likely finish it. The pace comes from your reading sessions over
  the last four weeks (pages read, over the days since the first of them, at least a
  week) when there are three or more; otherwise it's the median pages a day over your
  last dozen books with both dates and a page count, and needs at least two.
- **Reading sessions.** A session is a day you read a book and how far you got: one
  per book and day. Moving your page forward records today's session by itself, and
  marking the book read takes it to the last page. On the book's page you can see your
  sessions, log one for another day (with the page you reached and, if you like, how
  many minutes), and correct or remove one. Logging a session on a book you haven't
  started marks it as reading from that day. Your current page follows your latest
  session. Sessions are your own, and setting a book back to unread forgets them.
- **Where's that book.** Each copy can record where it's kept, in your own words
  ("Living room · shelf 2"). Places you've used before are offered as you type, and
  "living room" files with "Living room". The place shows on the book's page, the
  Library has a **Where** filter (including *No place set*), and search matches
  places too. In the scanner's shelf mode, say which shelf you're scanning and every
  book you add is filed there. A lent copy shows who has it instead.
- **Bookshelves.** **You → Bookshelves** is your home as it really is: rooms, the
  bookcases in each, and their shelves (numbered from the top), drawn as spines in the
  order the books stand. Either of you can build and arrange them. On a shelf,
  **Arrange** lists its books from the left end: move them along, to either end, onto
  another shelf or off it, or **Add books** from the library. **Scan shelf** opens the
  scanner on that shelf: scan from left to right and books you own go onto the end in
  that order (scan a shelf again to put it back in order); new books go on as you add
  them. A book's page can put a copy on any shelf. A shelved copy's place is the
  shelf's name ("Living room · Tall oak · Shelf 2"), so the Where filter, search and
  Pick work as before, and renaming a room or bookcase renames the place. Places typed
  before you had bookcases are listed under *Places you've typed*: **Make it a shelf**
  turns one into a room with a one-shelf bookcase (rename it later), or move its books
  onto a shelf you've built. Taking away a room, bookcase or shelf keeps the books, with
  no place.
- **Pick our next read.** From Up Next, the pick screen chooses a random book from the shelf that
  you haven't read or started, or that neither of you has. You can narrow it by length
  (short is under 250 pages, long over 450) and by place. It skips copies that are lent
  out, and books partway through a series when you haven't read an earlier one. Then
  add it to Up Next, start reading, or pick another.
- **Around the world.** **You → Around the world** maps where the authors of your
  books come from, or where the stories are set: what you've read, what your
  housemate has read, or the whole shelf. The map is shaded by how many books come
  from each country, and a list beneath it shows each country's books. On your own
  map, a country also shows books you could read from there next (unread on the
  shelf, on your wishlist, or Discover picks by authors Folio has placed), and
  **Somewhere new** lists countries you haven't read yet that you have books from.
  Author countries come from Wikidata in the background: the author's citizenship (the
  one matching their birthplace, if they have several), or else where they were born.
  Authors Wikidata doesn't know, or whose name matches more than one person, stay
  unplaced. Settings come from Wikidata's "narrative location", matched by Open
  Library work or by title and author; only some books have one, mostly well-known
  ones, and imaginary places aren't mapped. There are no targets or challenges.
- **Special copies.** Mark a copy as signed, a first edition, a special edition,
  sentimental or a gift, with an optional note ("Signed at Hay Festival, 2019").
  Special copies get a brass rosette on their cover, and the Library has a **Special**
  filter. Anyone in the household can mark any copy.
- **Tags and collections.** Give books your own tags ("Classics", "Summer reads").
  Tags are shared by the household and belong to the book, so a book you read from
  the library can be tagged too. "classics" files with "Classics". Each tag is a
  collection: **You → Collections** shows them all, and a tag's page shows its books,
  where you can rename it (renaming to an existing tag merges the two) or delete it.
  The Library has a **Tags** filter, and search matches tags.
- **Filters.** Besides owner, place, tags and special copies, the Library filters by
  your status (including *Paused* and *Didn't finish*) and, with a housemate, by
  *Unread by both* (nobody has read or started it) and *Read by them, not me*.
- **Tidy up.** **You → Tidy up** lists books on the shelf typed in by hand and not
  linked to Open Library, with no cover, no page count, or an author with no country,
  and books you own in two editions, each a tap from where to fix it.
- **Bulk edit.** In the Library, **Select**, tick books (or **All**), then **Change**:
  put them on a shelf in the order you ticked them, set where they're kept, add or
  remove a tag, change whose they are, mark them read (undated, for books read before
  Folio), add them to Up Next, or remove them. Books a change doesn't apply to (a
  housemate's own copy, a book you've already read) are left as they are and counted.
- **Linking a hand-entered book.** A book typed in by hand shows **Find it on Open
  Library** on its page. Choosing the match links it to that work, so it gets its
  series, subjects, "More like this", author pages and a typical page count. Only gaps
  (cover, description) are filled; what you typed stays.
- **Sorting.** The Library sorts by author (the default), title, recently added, series, your own
  rating, or year first published. The year is the household's corrected date if
  there is one, else Open Library's first publication year for the book, else the
  edition's date, so a 1991 reprint of Pride and Prejudice sorts under 1813.
- **Shelf view.** The library opens on a bookshelf of spines (grouped by series when
  sorted by series) and can switch to covers, or to **Rooms**: your own rooms,
  bookcases and shelves with the books where they stand, then the books on no shelf
  yet. Search and filters work there too, to find where a book is. A spine's
  thickness follows the page count and its colour comes from the cover (darkened
  where needed so the lettering stays readable). The title runs from the top and the
  author's surname sits at the foot. The choice of view is remembered on each phone.
- **More like this.** A book's page suggests related books: first those already in
  the household (on the shelf, or read by one of you) by the same author or sharing
  subjects, then well-rated books from Open Library. Each says why ("Also by…",
  "Also about…").
- **Lending.** Mark a copy as lent to a friend, with an optional note, and mark it
  returned later. Lent books show a badge, the **Lent out** filter lists them, and
  **You → Lent out** shows each loan as a library slip, longest out first.
  Either of you can lend or take back any copy on the household shelf.
- **Borrowed books.** The other direction: on a book's page (or straight from a scan
  or search), **I've borrowed it** notes who it's from (a library, a friend) and an
  optional due date. Up Next lists what you've borrowed, soonest due first, with
  "Due in 3 days" or "2 days overdue". **Given back** keeps it as history on the
  book's page. Your housemate sees what you've borrowed; only you change it.
- **Year in Books.** **You → Year in Books** shows books and pages read per year, a
  reading goal, books per month, your ratings, favourite authors and subjects, and
  your housemate's totals. A book counts in the year you finished it, in your own time
  zone. Pages come from each edition's page count, or, when an edition has none, from
  Open Library's typical page count for the book. Tap a month to see the books you
  finished then and the days you read. A calendar marks the days you read, started or
  finished a book (tap a day, or show them as a list), and the year's reading days and
  logged time sit with the other totals. **Your reading over the years** compares
  each year: how many books, their average length and rating, what they were about and
  your most-read author. Below that, **Your library** shows the shelf at a glance: how
  many books and copies, how much of it each of you has read, what you haven't read
  yet, special copies, the average length and how many books were added that year, and
  **How the shelf grew** charts books added each year (counted from when they were
  added to Folio, so an import shows as one big year). At the top, **On this day**
  remembers books you finished around today's date in earlier years ("A year ago
  today you finished…").
- **Literary DNA.** **You → Literary DNA** sums up your tastes from everything you've
  read: the themes you read about most (from Open Library's subjects), how long and how
  old your books are, fiction against non-fiction, how you rate, how often you go back
  to an author, how many countries your authors come from, and a few plain traits
  ("Drawn to long books", "Always trying new authors") once there's enough to go on.
  Below that it compares you with your housemate: how alike your themes are (0–100%,
  from the subjects you've both read), each theme side by side, what only one of you
  reads, and the books you both rated four or five stars.
- **Reading challenges.** Optional and off until you choose one, in Year in Books:
  *New voices* (5 books by authors you hadn't read before), *Passport stamps* (authors
  from 5 countries), *Shelf rescue* (5 books that were on the shelf before the year
  began), *Old friend* (a book first published before 1900), *Doorstop* (a book over
  600 pages) and *Their favourite* (a book your housemate gave 4 or 5 stars). Books
  already finished that year count, progress shows the books that count, and nothing
  nags you. Each person chooses their own, per year.
- **Import.** Bring in a Goodreads or StoryGraph export. See
  [Import from Goodreads or StoryGraph](#import-from-goodreads-or-storygraph).
- **Wishlist.** Wish for a book in any edition straight from search, or for one
  particular edition (scanned, or picked from the list). An any-edition wish shows a
  typical English edition and is fulfilled when the household adds any edition of
  the book. Pressing *Bought it* moves a book to the library as unread. Each wishlist
  book, and any book the household doesn't own, has search links to Waterstones,
  World of Books, Bookshop.org and Amazon. They search by ISBN, or by title and author
  for any-edition wishes and for World of Books (second-hand, so any edition will do).
  Folio has no deals with these shops.
- **Adding without a barcode.** Search results open a page about the book (cover,
  author, first published, description) with its editions below, best matches first.
  From there, **I have it** and **I've read it** use a typical English edition, so you
  needn't choose one. You can search Open Library by title or author, look
  up an ISBN, or enter every detail by hand.
- **Offline.** The app shell and your data from the last visit open without a
  connection; changes need one. Offline data is stored per account and deleted when
  you sign out.
- **Discover.** Personal book suggestions. They are worked out from each person's
  ratings, reading and wishlist, using free Open Library data: books your housemate
  loved that you haven't read, books you and your housemate would both like, more by
  authors you rated highly, new books from authors you like, and the best and
  currently popular books in your favourite subjects. Each pick says why it was
  chosen. Tap **Want to read** to add it to your wishlist, or ✕ so it's never
  suggested again. No paid APIs or AI are involved. See [How Discover works](#how-discover-works).
- **"You'd like this".** On a book's page, **Suggest to …** sends it to your
  housemate with a line of your own. It waits at the top of their Discover (with a dot
  on the Discover button) until they add it to Up Next or their wishlist, say "Not for
  me", or read it.
- **Export and restore.** You can download a versioned JSON file of your data at any
  time, and restore one under **You → Restore from an export**. See
  [Export your data](#export-your-data) and [docs/export-format.md](docs/export-format.md).

## Tech stack

| Part | Choice |
| --- | --- |
| Hosting | Cloudflare Workers (free plan) serving the API and the static app |
| Database | Cloudflare D1 (SQLite), plain SQL migrations |
| Frontend | React 19, React Router 7, TanStack Query, Tailwind CSS 4, Vite 8 |
| PWA | vite-plugin-pwa (Workbox), with an update prompt rather than silent updates |
| Scanning | [`barcode-detector`](https://github.com/Sec-ant/barcode-detector) ponyfill, using ZXing-C++ compiled to WebAssembly |
| Tests | Vitest 5 with `@cloudflare/vitest-plugin` (runs inside the real Workers runtime with a real D1) |
| Language | TypeScript throughout, strict mode |

There is no auth library, ORM or UI kit. Passwords use PBKDF2-SHA256 from Web Crypto.

## Prerequisites

- Node.js 22.6 or newer. The account scripts use `--experimental-strip-types`.
- npm 11. Run `npm -v` to check. npm 10 crashes on this dependency tree with
  `Cannot read properties of null (reading 'edgesOut')`. If you have npm 10, either
  upgrade (`npm install -g npm@11`) or prefix commands with `npx npm@11`.
- A free Cloudflare account, for deployment only. Local development needs no account.
- An iPhone running iOS 17 or later to use the app as intended.

## Install

```sh
npm install
```

npm 11 runs dependency install scripts only for packages approved in `package.json`
under `allowScripts`. That list approves `esbuild` and `workerd`, which both need to
download a platform binary. If npm reports a newly blocked script after an upgrade, run
`npx npm@11 install-scripts approve <package>` and then `npm rebuild`.

## Run locally

```sh
cp .dev.vars.example .dev.vars        # optional; every value in it is optional
npm run db:migrate:local              # creates the local D1 database in .wrangler/
npm run user:create -- --username alex --name "Alex" --household "Our Books" --local
npm run dev                           # http://localhost:5173
```

`npm run dev` runs Vite with the Cloudflare plugin. The Worker, the D1 database and
the frontend all run in one process with hot reload. The local database lives in
`.wrangler/state` and is separate from production.

The service worker is only built by `npm run build`, so PWA behaviour (offline mode,
the update prompt) can't be tried in dev. Use `npm run build && npm run preview` for
that.

Testing on a phone over Wi-Fi: the camera requires HTTPS on any address other than
`localhost`, so plain `http://192.168.x.x` won't scan. Either deploy (described below)
or use a tunnel such as `cloudflared tunnel --url http://localhost:5173`.

## Create the D1 database

Do this once, before the first deploy:

```sh
npx wrangler login
npx wrangler d1 create folio-db
```

Copy the `database_id` it prints into `wrangler.jsonc`, replacing
`REPLACE_WITH_YOUR_D1_DATABASE_ID`. The id isn't secret; it only works with your
Cloudflare account.

## Migrations

Migrations are plain SQL files in [`worker/migrations/`](worker/migrations/), applied
in filename order. Wrangler records which ones have run.

```sh
npm run db:migrate:local     # development database
npm run db:migrate:remote    # production database
```

To change the schema, add a new numbered file (for example `0002_add_notes.sql`).
Never edit a migration that has already run in production. The tests apply every
migration to a fresh database, so a broken migration fails `npm test`.

Some rules are enforced by the database itself, not only by the API:
- a book can't be on Up Next unless the household owns it;
- marking a book read takes it off Up Next;
- removing the household's last copy clears the Up Next entries, statuses and
  corrections that depended on it.

## Authentication and configuration

- **Accounts** are created from the command line only. Nobody can sign up through the
  app, and there are no invite links. No usernames or passwords are stored in this
  repository.
- **Passwords** are hashed with PBKDF2-SHA256 at 100,000 iterations, which is the most
  Workers' Web Crypto allows, with a per-user salt. They must be at least 10
  characters long.
- **Sessions** last 30 days and renew while in use. The cookie is `HttpOnly`,
  `Secure` and `SameSite=Lax`. The database stores only a SHA-256 hash of each token,
  so a leaked database can't be used to sign in.
- **Cross-site requests**: changes to data must come from Folio's own origin. Requests
  are checked with `Origin` and `Sec-Fetch-Site`.
- **Rate limits**:
  - sign-in: 20 attempts per IP and 10 per username every 15 minutes;
  - book lookups: 150 every 10 minutes per user;
  - searches: 120 every 10 minutes per user.
- **Who you are** always comes from the session. User ids sent by the app are never
  trusted. Every query is limited to your household.

Optional settings: none are required.

| Name | Kind | Purpose |
| --- | --- | --- |
| `GOOGLE_BOOKS_API_KEY` | secret | Lets Google Books fill gaps that Open Library leaves (descriptions, page counts). **Recommended.** Without a key Google is only asked when Open Library has no record, and Google's shared anonymous quota is often exhausted (it returns 429), so most fallbacks fail. Folio still works without it. |
| `NYT_API_KEY` | secret | Optional. Adds this week's New York Times bestseller lists to Discover: matching picks get a *Bestseller* badge and rank a little higher. It's a free key from [developer.nytimes.com](https://developer.nytimes.com) (create an app and enable the Books API). Without it, Discover still marks recent bestsellers using Open Library's own records. |
| `OPENLIBRARY_CONTACT` | var | A URL or email added to the User-Agent Folio sends to Open Library, which asks API users to identify themselves. |
| `APP_VERSION` | var | Shown in Settings. Bumping it also discards every device's offline copy of your data. Set in `wrangler.jsonc`. |

To get a Google key: open the Google Cloud console, enable the *Books API*, create an
API key and restrict it to that API. Then add it:

```sh
npx wrangler secret put GOOGLE_BOOKS_API_KEY        # production
echo 'GOOGLE_BOOKS_API_KEY=...' >> .dev.vars        # local (.dev.vars is gitignored)
```

`OPENLIBRARY_CONTACT` can go in `.dev.vars` locally. For production, add it under
`vars` in `wrangler.jsonc`, or use `wrangler secret put` if you'd rather not commit
it.

## Create the two accounts

The first account creates the household and the second joins it:

```sh
npm run user:create -- --username alex --name "Alex" --household "Our Books" --remote
npm run user:create -- --username sam  --name "Sam"  --join alex --remote
```

Each command asks for the password twice, without echoing it. For local development
use `--local` instead of `--remote`.

If someone forgets their password (this also signs them out everywhere):

```sh
npm run user:reset-password -- --username sam --remote
```

For scripting, the password can be passed in the `FOLIO_PASSWORD` environment
variable instead of typed. Keep it out of your shell history.

## Deploy

After [creating the database](#create-the-d1-database):

```sh
npm run db:migrate:remote
npm run deploy             # builds, then runs wrangler deploy
```

Then [create the accounts](#create-the-two-accounts) with `--remote`. Wrangler prints
the URL, `https://folio.<your-subdomain>.workers.dev`. To use your own domain, add it
under *Workers & Pages → folio → Settings → Domains & Routes* in the Cloudflare
dashboard.

When you update the app later: run any new migrations first (`db:migrate:remote`),
then `npm run deploy`. Open copies of the app will show an *Update available* prompt.

Everything here fits within Cloudflare's free plan: Workers allows 100,000 requests a
day, and D1 allows 5 GB of storage and 5 million reads a day.

## Install the PWA on iPhone

1. Open the Folio URL in **Safari** (not in an in-app browser).
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Open Folio from the home screen and sign in.

It opens full screen with its own icon and splash screen. Sign in once per device:
home-screen apps on iOS keep their own cookies, separate from Safari.

**Camera permission.** iOS remembers camera permission for home-screen apps less
reliably than for Safari, so you may be asked again after the app has been closed for
a while. This is iOS behaviour and can't be changed from a web app. If you tapped
*Don't Allow*, re-enable the camera under *Settings → Apps → Safari → Camera* (iOS 18;
older versions put Safari directly under *Settings*), or remove Folio from the home
screen and add it again.

## Test barcode scanning

> **Status: barcode scanning has *not* been tested on a physical iPhone.** What has
> been verified:
> - ISBN parsing and check-digit validation (unit tests);
> - the lookup pipeline (Worker tests, and real Open Library lookups during
>   development);
> - the Scan screen's error and fallback states, in desktop Chromium, which has no
>   camera.
>
> Real camera decoding on iOS still needs checking by hand. Use the checklist below.

Run the checklist on the deployed app, installed to the home screen, and again in
Safari:

- [ ] Tapping **Scan** asks for camera permission. Allowing it shows the rear camera,
      not the selfie camera, and not fullscreen video.
- [ ] Tapping *Don't Allow* shows a clear message and a **Type the ISBN** button that
      works.
- [ ] A paperback's EAN-13 barcode (starting with 978 or 979) is found within about
      2 seconds, at a normal distance, in ordinary indoor light. The book's details
      then appear.
- [ ] Holding the camera on the same barcode doesn't report it repeatedly.
- [ ] A grocery barcode, such as a drink can, shows "not a book" and doesn't look
      anything up.
- [ ] Scanning a book you already own says so, and doesn't add a second copy unless
      you choose to.
- [ ] Scanning a book on your own or your housemate's wishlist says so.
- [ ] **Shelf mode** on: three books scanned in a row are added one after another, and
      the counter goes up.
- [ ] **Scan shelf** from a shelf's Arrange page: books you own go straight onto the
      end of the shelf in the order scanned ("On the shelf"), without a sheet.
- [ ] You feel a tap (iOS 18 and later) or hear a chime (if the sound setting is on)
      when a book is found. Note that iOS mutes web audio when the ring/silent switch
      is set to silent.
- [ ] Leaving the Scan screen, or locking the phone, turns the camera off: the green
      indicator in the status bar goes out.
- [ ] Hardbacks with a price add-on (a small second barcode) still read correctly.
- [ ] With the camera unavailable, for example while another app is using it, a
      message appears rather than a blank screen.

Tips if it struggles: hold the barcode inside the frame, horizontally, about 10–20 cm
away. Glossy covers under a ceiling light can glare, so tilt the book slightly.

## Run the tests

```sh
npm test              # all tests, once
npm run test:watch    # rerun on change
npx tsc -b            # type-check every project (app, worker, scripts)
npm run lint          # oxlint
```

There are two groups of tests:
- **unit** (Node): ISBN parsing and conversion.
- **worker**: the real Worker running inside `workerd`, with a fresh D1 database that
  has every migration applied. These cover:
  - authentication and sessions;
  - household privacy and permissions;
  - library rules (owners, duplicate copies, corrections, search, sorting, paging);
  - Up Next and wishlist rules;
  - metadata lookups, with Open Library and Google responses stubbed;
  - database constraints and triggers;
  - the export.

No test calls the real Open Library or Google APIs.

On Windows, `npm test` goes through `scripts/vitest.mjs`, which works around a Vitest
bug with lower-case drive letters (`c:\`). Run tests through `npm test` rather than
`npx vitest` directly.

## Export your data

In the app: **You → Export library**. On iPhone this opens the share sheet, so you can
use *Save to Files*, AirDrop or Mail. Elsewhere it downloads a file.

The API endpoint is `GET /api/export` (signed in). It returns
`folio-<username>-<date>.json`.

The export contains your copies and the household's shared (*Ours*) copies, plus your
reading history and ratings (earlier reads of re-read books too), reading sessions, notes, Up Next, wishlist, the loans of your copies and the household's tags on those books. It doesn't contain your housemate's own copies
or lists. Each person exports their own. The format is versioned and documented in
[docs/export-format.md](docs/export-format.md).

### Restore from an export

**You → Restore from an export** loads an export back in, for example after starting
afresh. It merges, so it's safe to run more than once: nothing already in Folio is
changed or removed, and a second restore of the same file adds nothing.

- Each book is matched to one Folio knows (its Folio id, then ISBN-13, Open Library id,
  Google id, or a hand-entered book with the same title and authors), or recreated
  from the file's details without asking Open Library.
- Copies come back as yours or *Ours*, with their place and special-copy details. A
  place that's exactly a bookcase shelf's name puts the copy on that shelf.
- Your reading status is restored only where you have none (or the book is still
  *Unread*); earlier reads, sessions, notes, tags, Up Next (in order), wishlist and
  open loans are added unless they're already there.
- The app reads the file on the phone and sends it in batches (`POST /api/restore`,
  up to 25 books and 1 MB at a time), so a big library takes a little while and can
  be stopped and carried on.
- If the file is someone else's export, the app warns you before restoring it.

## Import from Goodreads or StoryGraph

In the app: **You → Import**, then choose the CSV file.

- **Goodreads:** on the website, *My Books → Import and export → Export Library*,
  then download the file when the link appears.
- **StoryGraph:** *Manage Account → Export StoryGraph Library*. The file arrives by
  email.

The file is read on the phone, and only the fields Folio keeps are sent, 20 books at
a time (`POST /api/import`). For each book:

1. Folio looks for an edition it already has with that ISBN, then searches Open
   Library by ISBN (one request per batch), then by title and author. If nothing
   matches, the book is added with the details in the export and no cover.
2. *Read*, *currently reading*, *paused* and *did not finish* books join your
   reading history with their rating and finish date. Goodreads has no did-not-finish
   shelf of its own, so exclusive shelves named `did-not-finish`, `dnf` or `abandoned`
   count, and `paused` or `on-hold` as paused. Anything you already have in Folio wins: the import only fills
   gaps. A *Read Count* above 1 adds that many earlier reads, without dates, so the
   book's page says "Read 3 times" (only if Folio has no earlier reads of it yet).
3. *Want to read* books go on your wishlist, unless the household owns them.
4. Books marked as owned can go on the shelf as yours (there's a switch), unless the
   household already has a copy.

Other custom shelves are skipped. StoryGraph's quarter stars are
rounded to whole ones. Running the same file again changes nothing. If Open Library
can't be reached, the affected books are reported as not imported and can be retried.

## How Discover works

Nothing here costs money or uses AI services.

1. **Taste.** Folio scores each book you've touched:
   - ★5 counts +3, ★4 +2, ★3 +0.5, ★2 −1.5 and ★1 −3;
   - unrated books you've read or are reading, and books on your wishlist, count +1;
   - an unrated book you paused counts +0.5, and one you didn't finish −1;
   - books on your Up Next count +0.75, and your own unread copies +0.4.

   Those scores are spread over each book's Open Library subjects ("fantasy",
   "psychology") and its authors. Each person has their own taste.
2. **Candidates.** About a dozen Open Library searches:
   - more by your three favourite authors;
   - the best-rated books in your top five subjects (taken from several favourite
     books, not just one);
   - recent books readers most want to read in your top subjects;
   - what's trending in them.

   Searches are limited to the languages of your books. Results are cached for
   six hours.
3. **Ranking.** Each candidate is scored on:
   - how well its subjects and author match your taste;
   - its community rating, pulled towards average when there are only a few
     ratings;
   - its popularity;
   - a boost for trending books and recent bestsellers.

   Folio leaves out books the household owns, books you've wished for, rated or
   dismissed, authors you rated poorly, and box sets and study guides. It shows at
   most two books per author, and no more than a third of the list can come from
   any one favourite book.
4. **Freshness.** Picks are stored, then recomputed when they're over a day old
   or your ratings or lists change. Stored picks show straight away while the new
   ones are worked out in the background. Refresh is limited to 10 times an hour.

Books your housemate rated ★4–5 that you haven't read come straight from the
database, so they're always up to date.

**New from authors and series you like** looks at your four favourite authors' books first
published this year or last, and at the series you've read or are reading (and didn't
rate below three stars): any book in them first published this year or last that you
don't have, as Wikidata lists the series and Open Library dates it. It keeps books in your languages and leaves out
reissues (illustrated editions, box sets, anniversary editions), titles the author
had already published, and anything you have or have wished for or dismissed. New
finds put a dot on the Discover button until you've seen them, and they drop off
after about two years.

**For you and your housemate** weighs books against both of your tastes: books on
the shelf neither of you has started, and both people's stored picks (which keep
their authors and subjects for this, so no extra searches are needed). A book
qualifies only through an author or a subject you both like, which is the reason
shown, and ranks by how well it suits whichever of you it suits less. Books either
of you owns, has wished for, started, rated or dismissed are left out. It needs you
both to have read or rated something.

Until you've read or rated something, Discover shows what's popular on Open
Library this week.

Limits: Open Library's subjects are crowd-sourced and noisy, so a few picks will
miss. "Trending" means popular with Open Library readers, which often overlaps with
BookTok but doesn't measure it directly.

## Project layout

```
shared/            Types and ISBN logic used by both the app and the Worker
worker/
  index.ts         Request routing, origin checks, security headers
  routes/          HTTP handlers (validation → service call → JSON)
  services/        Business rules (library, sessions, re-reads, notes, authors, tidy-up, bulk edit, restore, Up Next, wishlist, catalogue, series, shelf, bookshelves, countries, stats, export)
  db/              SQL queries
  providers/       Open Library, Google Books and Wikidata clients and normalisation
  migrations/      D1 schema
src/
  screens/         One file per screen
  components/      Shared UI (sheets, buttons, covers, tab bar…)
  api/             Fetch client and TanStack Query hooks
  scan/            Camera and barcode reading
  auth/            Session state
scripts/           Account management, icon generation, Windows test wrapper
test/              Worker test helpers and suites
public/            Icons, splash screens, _headers (CSP)
```

## Known limitations and deviations

- **`@cloudflare/vite-plugin` is pinned to 1.x.** Version 2 requires a
  `cloudflare.config.ts` and stops reading `wrangler.jsonc`. Folio stays on 1.x until
  that migration is worth doing.
- **`@cloudflare/vitest-plugin`** is the current name of what used to be
  `@cloudflare/vitest-pool-workers`. Older guides use the old name.
- **Google Books without a key** is rarely useful. See
  [configuration](#authentication-and-configuration).
- **Open Library covers can be slow**: the first load often takes 1–3 seconds while
  Open Library redirects to the Internet Archive. A placeholder cover shows until the
  image arrives. Once loaded, the service worker caches covers.
- **Works.** Folio groups editions into a work only when Open Library says they belong
  together. Books added by hand stay standalone editions.
- **Author countries** are one per author, as Wikidata records them. An author whose
  citizenship is a country that no longer exists may be listed under it (and not
  shaded on the map), or left unplaced. Very small countries (Singapore, Malta and others) are too small
  for the world map but still appear in the list below it.
- **Literary DNA** leans on Open Library's subjects, which are crowd-sourced: books
  without subjects only count towards length, age and ratings, and fiction against
  non-fiction is a guess from the subject words.
- **Story settings** are sparse: Wikidata records a narrative location for a minority
  of books, and a place in a country that no longer exists isn't mapped.
- **Reading sessions** are one per book and day, so several sittings on one day add
  up to one session. A day you read but didn't move your page or log a session doesn't
  show.
- **Bookshelves** aren't in the export as rooms and bookcases: each copy's place
  carries the shelf's name, so nothing is lost, but a restore doesn't rebuild the
  bookcases (build them again and restore puts copies back on shelves of the same name).
- **Re-reads** keep each earlier read's dates and rating, but reading sessions aren't
  split by read: a book's page lists all your sessions of it. Room and bookcase names are up to 30 characters, so a shelf's name fits a
  place.
- **Offline changes** aren't queued. Without a connection, Folio shows a clear "you're
  offline" message.

# Folio ideas

> **For Claude: read this first.**
>
> This is a scratchpad of quick ideas for Folio, jotted down as they came to mind. Nothing
> here is a requirement or a spec. The wording is rough, the sub-bullets are examples of
> what might be nice rather than a checklist, and some ideas may turn out to be a bad fit.
> Treat each one as a starting point for a conversation, not a set of instructions.

## How to use this file

**Adding ideas (me).** Drop a bullet under Features or Enhancements. A few words is
enough. Sub-bullets are optional extra thoughts. Put "(not for Claude)" on anything I
want to do myself.

**When I ask Claude to "check the ideas file" or "pick something":**

1. **Look at what exists first.** Read the README overview and check the code. Parts of
   some ideas are already built (see the *Already in Folio* notes, which may be out of
   date). Don't rebuild what's there.
2. **Suggest, then wait.** Unless I name an idea, propose one to build next, with a line
   on why and roughly how big it is, plus one or two alternatives. Wait for my go-ahead
   before writing code, unless I've said to just go ahead.
3. **Interpret freely.** Keep the spirit, not the letter: trim an idea to its best part,
   split a big one into a small first version, combine related ones, or suggest
   something better. Ask me about decisions that really change what gets built. Use
   sensible defaults for the rest.
4. **Fit the app.** Free tiers only, works well on iPhone, two people in one household,
   and the project rules in the README still apply.
5. **Skip anything marked "(not for Claude)".**
6. **When something ships,** move it to *Done* with the version and a line on what was
   actually built. If only part of an idea was built, leave the rest where it is.
   Otherwise, don't rewrite my ideas; add a *Note* line under one if it helps.

---

## Features

- **New release alerts** for new books by an author or in a series you like
    - *Already in Folio:* new books from your favourite authors in Discover, with a dot
      on the Discover button until seen (v1.8).
    - *Note:* new books in a series aren't flagged yet; Discover only suggests the next
      book in series you're reading.

- **Literary DNA**
    - Analyse reading history and show a visual profile of your tastes
    - e.g. genre spread, favourite themes, reading preferences
    - Compare against other household members

- **Insights dashboard**
    - Library at a glance: books owned, books read, % of the library read, unread count,
      special editions, etc.
    - Reading stats: books/pages this month or year, average book length, reading pace,
      favourite genres and authors
    - Visuals: a reading calendar of days you read, how your tastes change over time,
      library growth, household comparison
    - *Already in Folio:* Year in Books (You → Year in Books) shows books and pages read
      per year, a yearly goal, books per month, ratings, favourite authors and subjects,
      and your housemate's totals. Since v1.8 it also has the library at a glance and a
      calendar of days you started or finished a book.
    - *Note:* still to do: a monthly view, how your tastes change over time, and library
      growth over the years. The calendar can only show start and finish days until
      reading sessions exist.

- **More from the map**
    - *Already in Folio:* Around the world maps where authors are from (v1.5).
    - Another view: where stories are set
    - Recommendations that widen the spread of countries
    - Tap a country to see books read, wishlist books and recommendations from there

- **Reading challenges / achievements**
    - Books from new authors, from different countries, from your unread pile, a book
      published before 1900, etc.
    - *Already in Folio:* a yearly books goal in Year in Books.
    - *Note:* we decided against targets on the world map, so keep any of this optional
      and low-pressure.

- **Virtual bookshelf designer**
    - Rooms, then bookcases in each room, then individual shelves
    - Arrange books in the order they really stand
    - See a picture of the real collection
    - *Already in Folio:* each copy can have a free-text place ("Living room · shelf 2"),
      with a Where filter in the Library (v1.5).

- **Did not finish (and maybe Paused)**
    - A fourth status alongside Unread, Reading and Read
    - Kept out of "read" counts, but a soft negative for Discover
    - Goodreads and StoryGraph imports could keep DNF and paused books instead of
      skipping them

- **Re-reads**
    - Read a book more than once, each read with its own dates and an optional rating
    - Year in Books counts each read in its own year
    - *Note:* today there's one reading record per person per edition, so a re-read
      overwrites the old dates. Pairs well with reading sessions.

- **Private notes and favourite quotes**
    - A personal notebook on each book's page
    - Your housemate can see it but not change it
    - Not public reviews, so still fits the "household only" rule

- **Books we've borrowed**
    - The other direction of lending: where it came from (library, a friend)
    - Due-back date, shown on Up Next (a reminder in the app, not a notification)

- **"You'd like this": recommend to your housemate**
    - Send a book with a line of your own
    - Shows in their Discover with your reason

- **Author pages**
    - Tap an author: what the household owns and has read by them, their country,
      wishlist books, and their other works from Open Library

- **Series pages**
    - Each series: which books are owned, read or missing
    - One tap to wishlist a missing one
    - Could be where new releases in a series show up (see New release alerts)

- **Buddy read**
    - When you're both reading the same book, see each other's page progress on it

- **On this day**
    - A gentle "a year ago you finished…" in Year in Books

## Enhancements

- **Restore from a Folio export**
    - Load a Folio export back in, so the export is a real backup
    - Maybe a weekly automatic backup with a Cloudflare cron job (free tier)

- **Bulk edit in the Library**
    - Select several books, then set place, tags or owner, or remove them
    - Handy after cataloguing a whole shelf

- **Tidy-up list**
    - Books missing a cover, page count or author country
    - Works the household owns in two editions
    - Each with a link to fix it

- **Link a hand-entered book to its Open Library work later**
    - So it gets series, subjects and More like this

- **More Library filters for the household**
    - "Unread by both", "Read by them, not me"

- **New UI design (not for Claude)**
    - Get Claude Design to create a better interface, then implement it

- **Better reading tracking**
    - Start date, current page, mark as finished, series tracking
    - Estimated finish time from your reading speed
    - Reading sessions
    - *Already in Folio:* start and finish dates are recorded when you change status,
      page progress is optional (v1.4), and series are tracked (v1.4). Dates can be
      fixed by hand, and a book you're reading shows an estimated finish (v1.7).
    - *Note:* reading sessions are the part not built yet.

---

## Done

*Move ideas here when they ship: version, then a line on what was built.*

- **v1.8:** Related books explorer: "More like this" on a book's page, from the household
  (same author, shared subjects) then well-rated Open Library books, each with a reason.
- **v1.8:** Improve the shelf view: spines take the cover's colour and true thickness,
  titles run from the top with the surname at the foot, owner dots line up.
- **v1.8:** New release alerts (part): new books from your favourite authors in
  Discover, with a dot on the Discover button until you've seen them.
- **v1.8:** Insights dashboard (part): library at a glance and a reading calendar in
  Year in Books.

- **v1.7:** A book we'd both like: a "For you and …" row in Discover, from the shelf
  (unread by both) and both people's picks, through an author or subject you both like.
- **v1.7:** Custom tags and custom collections, as one feature: shared household tags
  on books, a Tags filter and search in the Library, and You → Collections with a page
  per tag (rename, merge, delete).
- **v1.7:** Better reading tracking (part): edit start and finish dates by hand, and an
  estimated finish from your usual pages a day.
- **v1.7:** Fewer edition choices elsewhere: "I have it" and "I've read it" on a book's
  page use a typical edition, so nothing needs an edition chosen first.
- **v1.6:** Buy links (Waterstones, World of Books, Bookshop.org, Amazon) on wishlist
  books and on any book you don't own.
- **v1.6:** Special copies: signed, first edition, special edition, sentimental or a
  gift, with a note. Rosette on the cover and a Special filter.
- **v1.6:** More Library sort options: your rating, and year first published.
- **v1.6:** Wishlist a book in any edition from search, via a new page about the book.
  Buying any edition fulfils the wish.
- **v1.5:** Where's that book (a place per copy), Pick our next read, Around the world
  map. These came from a brainstorm, not this file, but are listed so they aren't
  suggested again.

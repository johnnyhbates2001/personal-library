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

## Enhancements

- **Restore from a Folio export**
    - Maybe a weekly automatic backup with a Cloudflare cron job (free tier)
    - *Note:* loading an export back in shipped in v1.14; the automatic backup is still open.

---

## Done

*Move ideas here when they ship: version, then a line on what was built.*

- **v1.16:** A new layout: five tabs (Library, Reading, Scan, Wishlist, Explore), a
  profile sheet from your initials for settings and the rarer tools, Library views for
  Books (covers or spines), Rooms and Collections, a Reading tab led by what you're
  reading, "You might want" on the Wishlist, and badges for long loans and new picks.
- **v1.16:** Motion across the whole app: screens slide, tabs fade through, covers fly
  to their book page and back, scan opens from its button, sheets settle and drag to
  close, skeletons while loading, gliding lists, counting numbers, a celebration when
  you finish a book, and Reduce Motion respected throughout.

- **v1.15:** Books we've borrowed: who it's from and an optional due date, from a
  book's page or a scan, listed on Up Next soonest due first (overdue in red), with
  "Given back" kept as history; in the export and restore.
- **v1.15:** "You'd like this": suggest a book to your housemate with a line of your
  own; it waits at the top of their Discover until they take it up, dismiss it or
  read it.
- **v1.15:** On this day: Year in Books remembers books finished around today's date
  in earlier years.
- **v1.15:** Goodreads and StoryGraph imports keep the Read Count as undated earlier
  reads.

- **v1.14:** Re-reads: "Read it again" keeps each earlier read with its own dates and
  rating, earlier reads from before Folio can be added, and Year in Books counts every
  read in its own year (marked "again"). "Not re-reading after all" undoes it.
- **v1.14:** Buddy read: a book's page shows the page your housemate is on and how far
  ahead or behind you they are.
- **v1.14:** Bulk edit in the Library: select books, then shelve them (in order), set
  their place, add or remove a tag, change owner, mark read, add to Up Next or remove.
- **v1.14:** Link a hand-entered book to its Open Library work (from its page or Tidy
  up), filling only the gaps, for series, subjects, More like this and author pages.
- **v1.14:** Restore from a Folio export: merges into what's there, safe to run twice;
  the export now includes earlier reads.

- **v1.13:** Did not finish and Paused: two more statuses, kept out of read counts,
  a soft negative for Discover, Paused books grouped on Up Next, and kept by imports.
- **v1.13:** Private notes and favourite quotes on each book's page (with a page
  number), readable by your housemate, changed only by you, and in the export.
- **v1.13:** Author pages (the household's books by them, who's read what, country,
  and their other works to wishlist) and Series pages (owned, read and missing, one
  tap to wishlist a missing one).
- **v1.13:** Tidy-up list (no cover, no page count, author with no country, two
  editions) and Library filters *Unread by both* and *Read by them, not me*.

- **v1.12:** Virtual bookshelf designer: You → Bookshelves with rooms, bookcases and
  numbered shelves drawn as spines in their real order. Arrange a shelf by hand (move
  along, to another shelf, add from the library), scan a shelf left to right, put a
  copy on a shelf from its page, and turn typed places into shelves in one tap.

- **v1.11:** Literary DNA: You → Literary DNA, a profile of your tastes (themes,
  length, age, fiction or not, ratings, author loyalty, countries, a few traits) and a
  side-by-side with your housemate. This also finishes the *Insights dashboard*'s
  household comparison.
- **v1.11:** New release alerts (the rest): new books in series you read join
  "New from authors and series you like" in Discover, with the dot until seen.
- **v1.11:** Reading challenges: six optional yearly challenges you can switch on in
  Year in Books (new authors, five countries, shelf rescue, pre-1900, 600+ pages, a
  housemate's favourite), with progress and the books that count.

- **v1.10:** Better reading tracking (the rest): reading sessions. Moving your page
  records the day's session; log or correct one on a book's page, with minutes. The
  finish estimate uses your recent sessions.
- **v1.10:** Insights dashboard (part): a month view in Year in Books, a calendar of
  the days you read, your reading year by year, and how the shelf grew.
- **v1.10:** More from the map: a second map of where stories are set (from Wikidata),
  books to read from each country (shelf, wishlist, Discover), and a *Somewhere new*
  list of countries you haven't read yet.

- **v1.9:** New UI design: Folio restyled in the Lamplight design from Claude Design,
  across every screen, including a goal shelf in Year in Books, a Lent out screen of
  library slips, Collections as little shelves, and a stepped Import.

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

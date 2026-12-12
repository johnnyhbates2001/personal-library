# Folio: Product Specification

**Purpose of this document.** It describes what Folio does: its users, concepts, features,
rules, journeys, data and constraints. It is written for a product designer who will design a
completely new interface, primarily for iPhone, without seeing the current app.

**What this document deliberately leaves out.** Layouts, visual style, colours, type,
iconography, component shapes and navigation chrome. Wherever the current product has a
particular presentation, it is treated as an accident of implementation. Where the text says
"must", it is a functional requirement. Where it says "should" or "could", it is a
recommendation the designer may override. Example wording in quotation marks gives the
*meaning* a message must carry, not final copy.

---

## Contents

1. [Product summary](#1-product-summary)
2. [Users and context of use](#2-users-and-context-of-use)
3. [Product principles](#3-product-principles)
4. [Core concepts and glossary](#4-core-concepts-and-glossary)
5. [Permissions: who can do what](#5-permissions-who-can-do-what)
6. [Information architecture and navigation requirements](#6-information-architecture-and-navigation-requirements)
7. [Feature specifications, view by view](#7-feature-specifications-view-by-view)
8. [Key user journeys](#8-key-user-journeys)
9. [Business rules and edge cases](#9-business-rules-and-edge-cases)
10. [System feedback, states and messages](#10-system-feedback-states-and-messages)
11. [Platform and technical constraints](#11-platform-and-technical-constraints)
12. [Accessibility requirements](#12-accessibility-requirements)
13. [Data dictionary](#13-data-dictionary)
14. [Limits and thresholds](#14-limits-and-thresholds)
15. [Out of scope and future directions](#15-out-of-scope-and-future-directions)

---

## 1. Product summary

**Folio** is a private library app for one household, usually two people living together. Its
tagline is *"Your books. Your stories."*

It answers four questions:

1. **What books do we own, and where are they?** A shared catalogue of the physical books in the
   home, built mainly by scanning barcodes. Each copy records who owns it, where it is kept,
   whether it is special (signed, a first edition…) and whether it is lent out.
2. **What have I read, and what am I reading?** A personal reading history for each person, with
   status, star ratings, start and finish dates and optional page progress. This includes books
   that were never on the shelf (borrowed, from a library, read years ago).
3. **What should I read next?** A personal ordered reading queue ("Up Next"), a random picker for
   unread books on the shelf, and personal recommendations ("Discover").
4. **What do I want?** A personal wishlist, with links to booksellers, that turns into a library
   entry when the book is bought.

Around these sit reflective features: a yearly reading review with a goal ("Year in Books"), a
world map of where authors come from ("Around the world"), user-defined tags that act as
collections, and import from Goodreads or StoryGraph and export of personal data.

Folio is free to run and uses only free data sources (Open Library primarily, Google Books as a
fallback, Wikidata for series and author countries). It has no social network, no AI and no paid
APIs.

---

## 2. Users and context of use

### 2.1 Who uses it

- **A household of two adults** is the design centre. The data model supports a household of
  one, and technically more than two, and the interface must work for all three cases (see
  [9.11](#911-household-size)).
- Accounts are created by whoever hosts Folio, from the command line. **There is no sign-up,
  invitation, password reset or account editing inside the app.**
- Users are keen readers, not librarians. They want speed and delight more than bibliographic
  precision. The app should hide the distinction between an *edition* and a *work* unless the
  user needs it (see [4.2](#42-books-works-and-editions)).

### 2.2 Device and setting

- **Primary device: iPhone**, with the app installed to the Home Screen and running full screen
  as a standalone Progressive Web App (PWA). Portrait only.
- Desktop browsers and tablets must work but are secondary. Wider screens may show more books at
  once.
- **Typical moments of use:**
  - *Standing at a bookcase*, cataloguing many books one after another with the camera
    (one-handed, possibly in poor light).
  - *In a bookshop or at a friend's house*, checking "do we already own this?" or "is it on
    my wishlist?", often by scanning.
  - *In bed or on the sofa*, updating the page they're on, finishing a book, rating it.
  - *Deciding what to read next*, browsing the unread shelf or asking Folio to pick.
  - *Leisurely browsing*: recommendations, the year in review, the map, collections.
  - *Occasionally*: lending a book to a friend, recording where a book lives, importing a
    history, exporting data.

---

## 3. Product principles

These come from decisions already made in the product and should guide the new design.

1. **Scanning is the fastest path in.** Adding a physical book should take one scan and at most
   one confirmation. Bulk cataloguing of a whole shelf must be comfortable.
2. **Shared shelf, personal reading.** The library and its corrections, places, tags and loans
   belong to the household. Reading status, ratings, dates, progress, Up Next, wishlist,
   goals and recommendations belong to each person. You can **see** your housemate's personal
   data but never **change** it.
3. **Never make the user choose an edition unless they want to.** Folio picks a "typical
   English edition" for quick actions. Exact editions are available for those who care.
4. **Always explain why.** Every recommendation and related book carries a human reason ("Because
   you loved…", "Also by…", "You both like…").
5. **Low pressure.** Goals are optional. The world map deliberately has no targets or
   challenges. Nothing nags.
6. **Nothing is lost by accident.** Removing a book keeps your reading history and ratings.
   Corrections to book details can be undone. Destructive actions ask for confirmation.
7. **Honest about data.** Book data comes from crowd-sourced free sources and is often
   incomplete (no cover, no page count, no description). Missing data must look intentional, not
   broken, and the user can fix it.
8. **Works offline for reading, online for changing.** The last-seen library opens without a
   connection; changes need one and say so clearly.
9. **Plain, warm British English.** "Favourite", "colour", "Lent out", "Bought it". No jargon
   (no "edition IDs", "works", "metadata" in user-facing text unless unavoidable).

---

## 4. Core concepts and glossary

### 4.1 Household and members

- A **household** has a name (e.g. "Our Books") and one or more **members**.
- A **member** has a display name (e.g. "Alex"), a username, and an initial derived from the
  display name. The signed-in person is "you"; other members are "housemates".
- All data is private to the household. Nothing is shared outside it.

### 4.2 Books, works and editions

- An **edition** is a specific printing, normally identified by an ISBN (10 or 13 digits). It is
  what a barcode identifies and what sits on the shelf. Almost everything in Folio ("a book") is
  technically an edition.
- A **work** is the book in the abstract (e.g. *Pride and Prejudice*), which can have hundreds of
  editions. Works come from Open Library search and recommendations. Folio groups editions under
  a work only when Open Library says so; it never guesses.
- Users meet works when **searching** or **browsing recommendations**: a "page about the book"
  shows the work, with its editions listed below.
- A **typical edition** is Folio's automatic choice (English, with ISBN and cover where
  possible) used for one-tap actions: "I have it", "I've read it", "Want to read".

### 4.3 Copies and ownership

- A **copy** is one physical item on the household shelf: an edition plus an owner.
- **Ownership** is one of:
  - **Mine**: the signed-in person's copy;
  - **[Name]'s**: a housemate's copy;
  - **Ours**: shared by the household (displayed as "both of you").
- The household can hold **more than one copy of the same edition** (e.g. one each, or one mine
  and one ours), but only if the user explicitly confirms a second copy. Nobody can own the same
  edition twice, and there can be only one "Ours" copy of an edition.
- A book is **on the shelf** (owned) when the household has at least one copy.

### 4.4 Reading state (per person, per book)

| Element | Values | Notes |
| --- | --- | --- |
| **Status** | Unread · Reading · Read | Default Unread. |
| **Rating** | 1–5 whole stars, or none | Meanings: 1 "Didn't like it", 2 "It was OK", 3 "Liked it", 4 "Really liked it", 5 "Loved it". Kept if status changes later. |
| **Started** | date or none | Set automatically when the status becomes Reading. Editable. |
| **Finished** | date or none | Set automatically when the status becomes Read. Required while Read. Editable. |
| **Page** | whole number or none | Optional progress tracking while Reading. Cleared on finishing. |

- **Reading history** = every book you have a status or rating for, whether or not it's on the
  shelf. Books in your history but not owned are "off the shelf" and still count in stats,
  recommendations and the map.
- **Reading pace**: once you have finished at least **two** books with both dates and a page
  count, Folio knows your typical pages per day (median of your last dozen such books) and can
  estimate when you'll finish your current book.

### 4.5 Up Next

A personal, **ordered** queue of books you intend to read next. Only books on the household shelf
can be in it. A book leaves your Up Next automatically when you mark it Read, and when the
household's last copy is removed.

### 4.6 Wishlist

A personal list of books you want. Two kinds of wish:

- **This edition**: a specific edition (scanned or picked from a list).
- **Any edition**: the book in general; a typical edition stands in for display. It is fulfilled
  when the household adds *any* edition of that book.

A wish disappears automatically when the wisher (or the household, for "Ours") adds the book to
the shelf. "Bought it" moves a wish into the library as an unread copy.

### 4.7 Loans

A copy can be **lent** to someone outside the household (free-text name, optional note, date
lent). It is then "out" until marked **returned**. Folio remembers previous borrowers' names for
quick re-entry.

### 4.8 Places ("Where's that book")

Each copy can record **where it's kept** as free text in the household's own words ("Living room ·
shelf 2"). Places used before are offered for reuse; matching ignores case and keeps the first
spelling ("living room" files with "Living room"). A lent copy shows who has it instead of its
place.

### 4.9 Special copies

A copy can be marked special with any of: **Signed · First edition · Special edition ·
Sentimental · A gift**, plus an optional note ("Signed at Hay Festival, 2019"). Special copies
must be recognisable wherever books appear in the library.

### 4.10 Tags and collections

- **Tags** are the household's own labels on books ("Classics", "Summer reads"). They belong to
  the book (edition), so books off the shelf can be tagged too.
- Every tag is a **collection** that can be browsed. Tags are case-insensitive and keep the first
  spelling. Renaming a tag to an existing name **merges** them. Deleting a tag removes it from
  every book; the books themselves are untouched.

### 4.11 Series

A book can belong to a **series** with a position ("1", "2.5"). Series are found automatically in
the background (from Wikidata, or from Goodreads titles on import) and can be set by hand. Only
numbered series are found automatically. Series power the series strip on a book, grouping in the
library, and "Next in your series" recommendations.

### 4.12 Household corrections

Anyone in the household can **correct a book's details** (title, author, cover…). Corrections
apply only to this household, are visible to all its members, and remember the original so they
can be **restored**. Corrected fields are marked as edited.

### 4.13 Author countries

Each author is placed in one country (their citizenship, or birthplace), looked up in the
background. Some authors stay **unplaced** (unknown, or ambiguous name). Data arrives within
minutes of adding a book, so views using it must tolerate gradual completion.

---

## 5. Permissions: who can do what

"Personal" items can be **viewed** by every household member but **changed** only by their owner.

| Thing | Who can view | Who can change |
| --- | --- | --- |
| Library (copies on the shelf) | Everyone in the household | Add: anyone, for any owner |
| A copy's owner | Everyone | The copy's owner, or anyone for an "Ours" copy |
| Removing a copy | — | The copy's owner, or anyone for an "Ours" copy. **Not** a housemate's copy. |
| A copy's place | Everyone | Anyone, whoever owns it |
| A copy's special marking | Everyone | Anyone, whoever owns it |
| Lending / returning a copy | Everyone | Anyone, whoever owns it |
| Book details (corrections) | Everyone | Anyone (for owned books) |
| Tags on a book; renaming / deleting tags | Everyone | Anyone |
| Your status, rating, dates, page | Everyone (housemates see your status and rating) | You only |
| Your Up Next | Everyone (read-only for housemates) | You only |
| Your wishlist | Everyone (shown to housemates as gift ideas) | You only |
| Your reading goal and stats | You; housemates see your yearly totals | You only |
| Your recommendations | You only | You (want / dismiss / refresh) |
| Export | Your own data plus shared ("Ours") copies; never a housemate's own copies or lists | — |

When a user looks at something they can't change, the interface must say whose it is (e.g. "Only
Sam can change this") rather than silently hiding the control.

---

## 6. Information architecture and navigation requirements

### 6.1 Destinations

The product has the following destinations. Their grouping, hierarchy and navigation pattern are
for the designer to decide.

| Destination | Nature | Frequency | Notes |
| --- | --- | --- | --- |
| **Library** | Browse / search the household shelf | Very high | Home destination after sign-in. Three views: Books (covers or spines), Rooms, Collections. |
| **Scan** | Full-screen camera flow | High | Most important *action*. |
| **Book page** | Detail of one book (edition) | Very high | Reached from almost everywhere. |
| **Reading** | What you're reading now, then Up Next, finished lately, borrowed and paused; a housemate's too | High | Includes "Pick our next read". |
| **Wishlist** | Your wishes + housemates' | Medium | Opens with "You might want", a taste of Discover. |
| **Add a book** (search) | Search Open Library, look up ISBN | Medium | Also used in "wishlist mode". |
| **Page about a book** (work) | A work with its editions | Medium | From search, recommendations, series, related. |
| **Enter details by hand** | Manual entry form | Low | Fallback. |
| **Discover** | Personal recommendations | Medium | Has an "unseen new releases" indicator. |
| **Explore** | Your reading looking back: a rotating highlight, Year in Books, Literary DNA, Around the world, On this day | Medium | |
| **Profile** (a sheet from the avatar on every tab) | Account, appearance and sound, Import, Tidy up, Export, Restore, sign out | Low | |
| **Year in Books** | Yearly stats and goal | Low–medium | |
| **Around the world** | Author-country map | Low | |
| **Collections** | All tags | Low–medium | A view of the Library. |
| **A collection** | Books with one tag | Low–medium | |
| **Lent out** | Copies currently on loan | Low | Currently a library filter; could be its own view. |
| **Import** | Goodreads / StoryGraph import | Rare | |
| **Sign in** | Authentication | Rare | The only view available when signed out. |

### 6.2 Navigation requirements

1. **Scan must be reachable in one tap from the main top-level destinations**, and quickly
   from an empty library.
2. **Library, Reading, Wishlist and Explore** are the top-level areas a user switches between
   freely. They must keep their own scroll position and state when the user switches away and
   back.
3. **Discover** is reached from the Wishlist ("You might want"), and shows an **"unseen new
   picks" indicator** there and as a dot on the Wishlist tab. Viewing Discover clears it. A loan
   out a long while (8 weeks) shows as a count on the Library tab and a dot on the Lent out chip.
4. **Add a book** (search or manual) must be reachable from the Library, and a wishlist-flavoured
   version from the Wishlist.
5. **Every book page is deep-linkable** (each view has a stable URL). Back must always return to
   where the user came from, with filters, search text and scroll position intact.
6. **Library filters, sort and search are part of the address**, so other views can link
   straight into a filtered library: "Browse unread books" opens the library filtered to unread;
   "Lent out" opens it filtered to lent copies; a collection can open the library filtered by its
   tag.
7. **Scan is immersive**: while scanning, other navigation is out of the way. Closing returns to
   the previous view, or to the Library if scan was opened directly.
8. Focused tasks (changing a page number, lending a copy, editing details, choosing a sort, etc.)
   are short interruptions on top of the current view; dismissing them returns to exactly where
   the user was. The designer chooses how these are presented.
9. **Unknown addresses** show a friendly "this page is missing" view with a way back to the
   library.
10. Signed-out users who open any address go to Sign in and, after signing in, land on the
    address they originally asked for.

### 6.3 Cross-links between views (the "web" of the product)

- Any book cover or title anywhere → that **book page** (if Folio knows it) or the **page about
  the book** (if it's only on Open Library).
- Book page → its **collections** (tags) → the **library** filtered by that tag.
- Book page → other books in its **series**, and **related books**.
- Reading (empty Up Next) → **Pick our next read**, or **library filtered to unread**.
- Wishlist → **Discover**; any wishlist book → **book page**.
- Discover → **book page** or **page about the book**.
- Year in Books → any listed **book page**; empty year → **Import**.
- Around the world → **book pages** per country.
- Import (finished) → **Year in Books** or **Library**.
- Explore → Year in Books, Literary DNA, Around the world, On this day.
- Profile → Import, Tidy up, Export, Restore. Library › Rooms → the bookshelves designer.

### 6.4 Motion

Every screen moves the same way, so no part of the app feels different. The tokens and the code
are in `src/lib/motion.ts` and `src/index.css`.

- **Between screens:** a new screen slides in from the right and Back slides it away (in the
  installed app, a swipe from the left edge does the same, following the finger). Tabs fade
  through while the tab bar's highlight slides. A tapped cover flies to its place on the book
  page, and home again on Back. Scan opens out of the scan button as a growing circle.
- **Sheets** rise and settle, can be dragged down to close, and always animate out. The profile
  sheet sinks the screen behind it a little.
- **Content:** loading shows skeletons shaped like what's coming; lists rise in turn (at most ten
  staggered); filtered and reordered lists glide; numbers count up, rings sweep and bars grow on
  first show; disclosures open to their height; toasts, banners and badges animate in and out.
- **Moments:** finishing a book gets a celebration with a quick rating; adding a book sends its
  cover to the tab it went to; errors give a small shake.
- **Timing:** 160ms for presses and toggles, 220ms for fades and anything leaving, 320ms for
  swaps, 460ms for screens and sheets. Exits are faster than entrances; nothing blocks a tap.
- **Reduce Motion** turns movement into short crossfades and stops anything that loops.

---

## 7. Feature specifications, view by view

Each view lists: **purpose**, **content** (in rough priority order), **actions**, **states** and
**rules**. Layout and form are left to the designer.

### 7.1 Sign in

**Purpose.** Authenticate one of the household's pre-created accounts.

**Content.** Product name and tagline; username; password; a note that accounts are created by
whoever runs this Folio (no sign-up exists).

**Actions.** Sign in.

**States and messages.**
- Empty fields: "Enter your username and password."
- Wrong credentials: "That username and password don't match."
- Too many attempts: "Too many sign-in attempts. Please wait a few minutes and try again."
  (Limits: 20 attempts per network address and 10 per username every 15 minutes.)
- **Session expired** (the user was signed in and the server ended the session): explain
  "You've been signed out. Please sign in again."
- Busy state while signing in.

**Rules.** Username is not case-sensitive in practice and should not auto-capitalise or
auto-correct. Password manager autofill must work. Sessions last 30 days and renew with use, so
sign-in is rare. On iPhone the Home Screen app keeps its own sign-in separate from Safari.

---

### 7.2 Library

**Purpose.** See, search and filter every book the household owns.

**Content.**
- **Count** of books matching the current view (e.g. "1,204 books").
- **Book collection**, each book showing:
  - cover (or a designed placeholder when there's none, see [11.5](#115-book-covers));
  - title, author;
  - **your status** if Reading or Read (Unread is the default and needs no mark);
  - **special copy** indicator;
  - **lent** indicator (if any copy is lent);
  - **who owns it** (one or more owners: you, a housemate, ours) when the view shows everyone's
    books in a multi-person household;
  - a **sort-dependent extra**: your star rating (or "Not rated") when sorted by rating; the
    first-published year (or "Year unknown"; BC years shown as "BC") when sorted by year.
- Books load progressively as the user scrolls (pages of 60).

**Three representations** of the collection, switchable, the choice **remembered on this device**:
1. **Covers**: books as covers.
2. **Shelf**: books as **spines standing on a shelf**. This is a loved feature and must be kept
   in some form. Data it encodes: spine **thickness reflects page count**; spine **colour comes
   from the cover image** (adjusted so text stays legible), or a stable fallback derived from the
   title; spine text is the **title** and the **author's surname**; currently-reading books are
   marked (owners aren't marked on spines: it looks cleaner; covers show them); a book whose copies are **all lent out** is visibly
   absent or faded. The visual metaphor is the designer's to reinterpret.
3. **Rooms**: the household's own rooms, bookcases and shelves (see Bookshelves), each shelf's
   spines in the order they stand, then books **not on a shelf yet**, grouped by typed place.
   Search and filters leave only the matching books (and the shelves that hold them), so it
   answers "where is it?". Sort only orders the books not on a shelf.

**Search.** One free-text search matching **title, author, ISBN, place and tag**. Results update
as the user types (lightly debounced). Clearing is one action.

**Filters** (combinable; all are AND-ed together):
| Filter | Options | Visibility |
| --- | --- | --- |
| Owner | Everyone (default) · Mine · [Each housemate]'s · Ours | Only in a household of 2+ |
| Status (yours) | Unread · Reading · Read (or none) | Always |
| Lent out | on/off, with current count | Only when something is lent (or the filter is active) |
| Special | on/off | Always |
| Where | Anywhere · each place used (with copy counts, most used first) · "No place set" (with count) | Only when places exist |
| Tag | Any · each tag (with book counts) · link to browse all collections | Only when tags exist |

**Sort** (one at a time): **Author** (default) · **Title** (ignoring leading "The", "A",
"An") · **Recently added** (newest first, in one run, not split by month) · **Series** · **My rating** · **Year published**.
- "Year published" uses the household's corrected date if any, else Open Library's first
  publication year for the work, else the edition's date (so a 1991 reprint of *Pride and
  Prejudice* sorts under 1813).
- **Series sort groups the books by series**, in series order, with a heading per series (with a
  count), each book showing its number in the series ("Book 3"); books not in a series come last
  under "Not in a series".

**Actions.** Open a book; switch representation; open Discover (with the new-releases indicator);
add a book (search / manual); scan.

**States.**
- Loading: placeholder collection.
- **Empty library (first run)**: welcoming message, primary action **Scan a book**, secondary
  **Search or add by hand**.
- **No matches** for search/filters: say so and suggest changing the search or clearing filters.
- Error with nothing cached: message and retry.
- Offline: shows the last saved library (see [11.3](#113-offline-behaviour)).

---

### 7.3 Book page

**Purpose.** Everything about one book for this household, and every action on it. The richest
and most visited view. It must work for **three situations**:
- **A. Owned**: on the household shelf;
- **B. Not owned, in someone's reading history or wishlist**;
- **C. Not owned, newly marked read** (e.g. a library book).

**Content and actions**, grouped by purpose (priority roughly top to bottom):

#### 7.3.1 Identity
Cover (large), title, subtitle, author(s), series line ("Book 2 of *Mistborn*" or "Part of
*Discworld*" when the number is unknown).

#### 7.3.2 Your reading
- **Status control**: Unread / Reading / Read.
  - Marking **Read** while the book is in your Up Next removes it and says so: "Marked as read and
    taken off Up Next".
  - For an off-shelf book (situation B/C) with no rating and no wishlist entry, choosing
    **Unread** removes it from your reading history entirely; confirm with "Taken out of your
    reading history" and go back.
- **Rating** (1–5 stars), shown once the book is Read or already rated. Choosing your current
  rating again clears it. Show the meaning of the chosen rating ("Loved it"), or a prompt ("How
  did you like it?") when unrated.
- **Reading dates** (when status is Reading or Read): "Started 3 Dec · Finished 9 Dec", or a
  prompt "When did you start?". Editing:
  - Started: optional ("Leave empty if you don't remember"); not after Finished; not in the
    future; not before 1900.
  - Finished (only for Read): required; not before Started; not in the future.
  - Messages: "Choose when you finished it.", "The start can't be after the finish."
- **Progress** (only while Reading), optional:
  - Not yet tracked: a quiet invitation "Track your page (optional)".
  - Tracked: "Page 120 of 300" with percentage and progress visual (percentage only if the page
    count is known).
  - Editing the page: numeric entry (whole number 0–50,000), with **quick increments of +10,
    +25, +50** once a page has been set, and **Stop tracking pages**.
  - Setting a page on an unstarted book marks it Reading.
- **Finish estimate** (while Reading, when your pace is known and the page count is known): "At
  your usual 42 pages a day, you'll finish in 3 days / tomorrow / any day now / around 14 Dec".
  Uses your page if tracked, otherwise the start date.
- **Up Next toggle** (owned books only): add to / remove from your Up Next, clearly showing
  whether it's in it. Confirmation messages "Added to Up Next" / "Removed from Up Next".
- **Housemates' reading**: e.g. "Sam has read this and rated it ★★★★" / "Sam is reading this".
  Shown only for housemates with a status other than Unread or a rating.

#### 7.3.3 Ownership (situation A)
A summary of the copies: owners ("Alex", "Both of you (Ours)", or "2 copies: Alex, Ours"), any
**loans** ("Lent to Kasia · 3 weeks ago"), **places** (one place, or each copy's place, or an
invitation "Add where it's kept"), and **special markings** with notes.

**Managing copies** (one focused task covering every copy). For each copy:
- **Owner**: changeable (Mine / [Housemate]'s / Ours) if you may manage this copy and the
  household has 2+ members; otherwise a statement ("Sam's copy", "Both of you").
- **Place** (hidden while lent): shows the place or "Not sure where it is"; Set / Move / Clear.
  Entry offers up to 8 previously used places as one-tap suggestions, filtered as you type
  (80 characters max).
- **Special**: "An ordinary copy" or its markings; Mark special / Edit; choose any of the five
  markings and an optional note (300 characters); Save requires at least one marking or a note;
  "Not special" clears it.
- **Loan**:
  - Not lent: "Lend it to someone" → borrower's name (required, 80 characters, with up to 6
    recent borrowers as one-tap choices) and optional note (300 characters, e.g. "Back after the
    holidays") → confirmation "Lent to Kasia".
  - Lent: "Lent to Kasia", date, time since, note; **Returned** → "Welcome back, *[title]*".
- **Added** date.
- **Remove** (if you may manage this copy) or "Only Sam can change this".
- **"We have another copy"** (multi-person households, unless you already have both your own and
  the shared copy): choose whose → "Copy added".

**Removing**:
- If you can remove exactly one copy, go straight to confirmation; if several, choose which.
- Last copy: "Remove *[title]*? It will be taken off your shelf and out of Up Next. What you've
  read and rated stays in your reading history." → "Removed *[title]*" and return to the library.
- Not the last copy: "Remove this copy? Sam's copy stays on the shelf." → "Copy removed".

#### 7.3.4 Not on the shelf (situations B and C)
- A note: "Not on your shelf. Read it somewhere else?" (nothing recorded yet) or "Not on your
  shelf · in your reading history".
- If it's on **your wishlist**: "On your wishlist" (and/or "On Sam's wishlist"), owner choice, and
  **"Bought it — add to library"** → "Moved to your library".
- If it's only on a **housemate's wishlist**: say so (a gift idea).
- Otherwise: **"We own a copy"** → choose whose → "Added to your library".
- **Where to buy**: links to Waterstones, World of Books, Bookshop.org and Amazon (UK sites),
  opened externally. They search by ISBN, except World of Books (second-hand, any edition) which
  searches by title and author. Folio has no commercial relationship with these shops.

#### 7.3.5 Tags
The book's tags (A–Z), each opening its collection; "Add a tag" or "Edit tags". Editing:
- Explanation: tags are your own labels, shared with your household, and each is a collection.
- Current tags, each removable.
- Add a new tag (40 characters max); a typed tag not yet added counts when saving.
- Existing household tags offered as suggestions ("Your tags"), filtered as you type ("Matching
  tags"). Choosing an existing tag keeps its spelling.
- At most **12 tags per book** ("12 tags is the most").

#### 7.3.6 In this series
When the book's series has 2+ known books: every book in order with its number ("Book 3"),
marked as **this book**, **read**, **reading**, **on your shelf**, **in your household** or **not in
Folio** (visibly less present). Tapping opens the book page, or the page about the book when
it's only on Open Library.

#### 7.3.7 More like this
Related books, **household first** (on the shelf or read by someone, same author or shared
subjects), then **well-rated books from Open Library**. Each shows cover, title, a **reason**
("Also by Ursula K. Le Guin", "Also about dragons and magic"), where it is ("On your shelf" / "In
your household"), and a read marker if you've read it. Loads only when the user approaches that
part of the page. Hidden if there are none.

#### 7.3.8 About this book
Description (long ones collapsed with "Read more" / "Show less"). Plain text with paragraphs.

#### 7.3.9 This edition
Facts, each shown only if known: Publisher, Published, Pages, Edition, Format, Language (full
name, e.g. "French"), ISBN-13, ISBN-10. Corrected fields are marked **edited**. "Added [date]"
(earliest copy).

#### 7.3.10 Edit details (owned books)
Edit: Title (required), Subtitle, Authors, Publisher, Published, Pages (number), Edition, Series,
Number in series, Language code (e.g. "en"), Cover image URL, Description.
- Explain scope: "Changes are shared with your household, and nobody else." (single-person
  household: "Changes only affect your library.")
- **Restore original details** when any field is corrected → "Original details restored".
- Save → "Details saved". No changes → just close. Missing title → "A title is required."

#### 7.3.11 States
- Loading.
- **Gone**: "This book isn't in your library or reading history any more." (e.g. removed on the
  other phone). No retry.
- Error: message and retry.

---

### 7.4 Scan

**Purpose.** Identify books by their barcode, fast, one after another.

**Content.**
- Live rear-camera view with an indicated target area.
- Guidance: "Point at the barcode on the back of a book" (or "Scan one book after another" in
  shelf mode).
- **Shelf mode** switch (remembered on this device).
- In shelf mode, **"Which shelf is this?"**: the place every book added now is filed under
  (remembered on this device). Setting it pauses scanning; options: choose/enter a place (with
  suggestions) or "No place".
- A **session counter**: "3 added this session".
- **Type ISBN** always available as an alternative.
- Close.

**Phases and what the user sees:**

| Phase | Requirement |
| --- | --- |
| Starting | "Starting camera…" |
| Needs a tap | iOS sometimes blocks auto-starting video: show a clear **Start camera** action. |
| Scanning | Live view and active scanning cue. |
| Not a book | Feedback (low tone + haptic, see [11.6](#116-haptics-and-sound)) and a hint for ~3.5 s, scanning continues: a 12-digit product barcode → "That's a product barcode. Look for the one with 'ISBN' printed above it."; anything else → "That barcode isn't a book's ISBN. Try the one on the back cover." |
| Detected | Success feedback (chime + haptic), scanning pauses. |
| Looking up | "Finding your book…" |
| Found | The **result decision** ([7.5](#75-the-result-decision-shared-by-scan-search-and-manual-entry)) over the camera. Dismissing resumes scanning. |
| Not found | "We couldn't find this book. ISBN 978… isn't in Open Library or Google Books. You can add it by hand. The ISBN is filled in for you." → **Enter details by hand** or **Scan another book**. |
| Lookup failed | The error (e.g. "Book details aren't available right now. Check your connection, or add the book by hand.") → **Try again** or **Scan another book**. |
| Camera problem | Title + explanation, **Type the ISBN**, and **Try again** where it can help (see below). |

**Camera problems** (each needs its own explanation):
| Problem | Meaning to convey | Retry offered |
| --- | --- | --- |
| Denied | Camera access is off; reopen Folio and allow, or check Settings › Safari › Camera; you can type the ISBN | Yes |
| Unavailable | No usable camera on this device | Yes |
| In use | Another app may be using the camera | Yes |
| Unsupported | This browser can't use the camera; try Safari | No |
| Insecure | Needs a secure (https) connection | No |
| Unknown | Something stopped the camera | Yes |

**After a successful add:**
- **Shelf mode on**: a brief confirmation over the camera ("Added to your library: *[title]*" /
  "Added to your wishlist: …"), the counter increments, scanning resumes immediately.
- **Shelf mode off**: added to library → go to that **book page**; added to wishlist → brief
  confirmation and resume scanning; "View book" → book page.

**Type the ISBN** (focused task): explanation ("It's printed above the barcode, or on the
copyright page. 10 or 13 digits."), numeric entry, Look up (enabled from 9 digits). Errors: "One of
the digits looks wrong. Check it against the book." (bad check digit), "That number isn't a book
ISBN.", "ISBNs have 10 or 13 digits."

**Rules.**
- Only EAN-13 book barcodes (978/979 prefix) are books; check digits are validated; ISBN-10s are
  converted.
- The same barcode is not reported twice in a row (holding the camera still doesn't repeat).
  Dismissing a "not found"/"failed" result forgets it so it can be retried.
- Barcodes with a price add-on (small second barcode on hardbacks) must still read.
- **The camera must turn off** when leaving the view or when the app goes to the background, and
  restart on return if the user was scanning.
- Lookups are rate-limited (150 per 10 minutes per user): "That's a lot of lookups at once. Give
  it a minute and try again."

---

### 7.5 The result decision (shared by scan, search and manual entry)

Whenever Folio has identified an edition, the user sees what it is and the **right next step for
the household's situation**. Content: cover, title, author, an edition line (edition, format,
publisher, year), ISBN.

| Situation | What to say | Actions |
| --- | --- | --- |
| **You (or the household, as Ours) already own it** | "You already own this book." / "This is already on your shared shelf." | **View book** |
| **Only a housemate owns it** | "Sam already has this book." | **View book**; **I have my own copy** (adds a second copy as yours) |
| **On your wishlist** | "This is on your wishlist. Did you buy it?" | Owner choice; **Move to library** |
| **New to the household** | — | Owner choice (multi-person households); **Add to library**; **Add to wishlist**; **I've read it, but don't own it** (adds to your reading history as Read) |
| **On a housemate's wishlist** (and not owned) | "This is on Sam's wishlist (too)." | In addition to the above |

- **Context changes emphasis**: when the user came to add to the wishlist, "Add to wishlist" is
  the primary action; otherwise "Add to library" is.
- In **shelf mode**, new copies are filed under the current shelf's place.
- Race condition: if someone else added it a moment ago → "Someone just added this book."
- After adding outside the scanner: library → toast "*[title]* added to your library" and open
  the book page; wishlist → toast and open the Wishlist.

---

### 7.6 Add a book (search)

**Purpose.** Find a book without its barcode.

**Content and actions.**
- One input: "Title, author or ISBN".
  - If the input **looks like an ISBN**, the action becomes **Look up ISBN** and goes straight to
    the result decision. Errors: "That number isn't a book ISBN.", "That doesn't look like a valid
    ISBN. Check the digits." On failure, offer **Enter the details by hand** (ISBN prefilled).
  - Otherwise **Search** Open Library, scoped to **Anything / Title / Author** (changing scope
    re-runs the search). Minimum 2 characters.
- **Results** (works): cover, title, author, "First published 1937 · 52 editions". Tap → page
  about the book.
- Shortcuts: **Scan a barcode instead** (not in wishlist mode), **Enter details by hand**.

**Wishlist mode.** Reached from the Wishlist. Titled for adding to the wishlist; wishlist actions
take priority throughout the flow (work page, result decision, manual entry).

**States.** Searching; error with retry; "No books found. Try another spelling, or add the book by
hand."; results dim while refreshing. Rate limit (120 searches per 10 minutes): "That's a lot of
searches at once. Give it a minute and try again."

---

### 7.7 Page about a book (work and its editions)

**Purpose.** Show a book before an edition is chosen, offer one-tap actions with a typical
edition, and list editions for those who want the exact one.

**Content.**
- Cover, title, author, "First published 1937". (Shown immediately from what the previous view
  knew, while the rest loads.)
- Household status: **"Your household already has this book."**, or **On your wishlist** (opens
  the Wishlist), or **Add to wishlist** (any edition: "Any edition: choose one when you buy it.")
  → toast "*[title]* added to your wishlist" with a **View** action.
- When not owned: **I have it** and **I've read it** ("Adds a typical edition. Want the exact
  one? Pick it below.") → toast and open the new book page.
- Description (collapsed if long), up to 6 subjects.
- **Editions**, best matches first (English, with ISBN and cover): first 8, then "Show all N
  editions". Each: title and subtitle, edition line, pages, language, ISBN. Guidance: "Got a copy?
  Pick the one that matches it: check the cover, publisher and year. Or scan its barcode."
  Tapping an edition fetches it (progress on that item) → result decision ("Is this your book?").
- "Can't see yours? Add it by hand."

**States.** Overview failed → "Couldn't load more about this book. You can still pick an edition
below."; editions loading / error with retry / "No editions listed. You can still add your copy by
hand."

---

### 7.8 Enter details by hand

**Purpose.** Add a book no database knows.

**Fields.** Title (required), Author ("Separate several authors with commas"), ISBN (optional,
validated), Publisher, Published (e.g. "2004"), Pages (number), Description. ISBN may be prefilled
from a failed lookup.

**Validation.** "Give the book a title.", "That ISBN doesn't look right. Check it, or leave it
blank.", "Pages should be a number."

**Then** the result decision ("Add this book").

---

### 7.9 Reading (Up Next)

**Purpose.** Keep up with what you're reading; plan what to read next; see what housemates plan.

**Content.**
- A **Me / housemate** switch at the top when you share the library.
- **Reading now**: a card for each book you have on the go, with the cover, your page and a meter,
  a housemate reading along shown as a marker on it ("Buddy read"), and **Update page** and
  **Finished** (which celebrates and asks for a rating).
- **Your queue, in order**, each with its position number, cover, title, author, and if you're
  reading it: progress ("p. 120 of 300" with a progress visual) or a "Reading" marker.
- **Pick our next read** entry point ("A random unread book from your shelf").
- **Finished lately**: covers of this year's most recent reads with your stars, and a link to
  Year in Books.
- **Borrowed** and **Paused** books.
- On a housemate's side: what they're reading, then **their Up Next** (read-only, numbered), or
  "Nothing lined up yet."

**Actions.**
- Open a book.
- **Reorder** your queue (direct manipulation, with haptic ticks as the item passes positions,
  **plus an accessible non-drag alternative** such as move up/down).
- **Edit mode** to remove items ("Removed *[title]*").
- Pick our next read.

**States.** Loading; error with retry; **empty**: "Not sure what to read next? Let Folio pick
something from your shelf, or browse your unread books." → **Pick our next read** / **Browse
unread books** (library filtered to Unread).

**Rules.** Reordering sends the complete new order; if the list changed on another device
meanwhile: "Your Up Next changed on another device. Refresh and try again." Adding a book
already queued: "That book is already in your Up Next." Only owned books can be added.

---

### 7.10 Pick our next read

**Purpose.** Remove decision fatigue: a random unread book from the shelf.

**Filters** (remembered on this device; changing a filter while a pick is shown re-picks):
- **Who hasn't read it**: "New to me" / "New to both of us" (multi-person households only).
  "Unread" means not read and not started.
- **Length**: Any / Short (under 250 pages) / Medium (250–450) / Long (over 450), with the range
  explained.
- **Where**: Anywhere / each place (only if places exist).

**Result.** Cover, title, author, series and number, pages, places, and "One of 14 matches" / "The
only match".

**Actions.** **Up Next** (adds; then shows it's in Up Next); **Start reading** (marks Reading and
opens the book page); **Pick another** (disabled with "No others match" when only one matches);
open the book.

**Rules.** Skips books whose copies are all lent out, and books partway through a series when you
haven't read an earlier book. Doesn't repeat a pick until every match has been shown, then starts
again. Nothing matches: "Nothing matches. You've read or started every book like that. Try fewer
filters." (or "…has been read or started by one of you").

---

### 7.11 Wishlist

**Purpose.** Remember books you want; turn them into owned books; see housemates' wishes as gift
ideas.

**Content.**
- Count ("4 books to look out for").
- **Your wishes**: cover, title, author, and "Any edition" or the edition line. **Bought it**.
  **Where to buy** links (only if the household doesn't already have it; any-edition wishes search
  by title and author).
- **For you**: a teaser of up to 8 Discover picks ("Picked from what you've read and loved") with
  **See all** → Discover. Hidden if there are none.
- **Each housemate's wishlist** ("Gift ideas, perhaps.", or "Nothing on it yet."), each book
  marked if it's already on the shelf.

**Actions.** Open a book; **Add to wishlist** (search in wishlist mode); **Edit mode** to remove
("Removed from wishlist"); Bought it.

**Bought it** (focused task):
- "*[title]* will join your library as unread and leave your wishlist."
- For any-edition wishes: "Which edition did you get?" → **Scan its barcode** or **Choose from the
  list** (the work's editions), or just add the edition shown.
- Owner choice (multi-person households).
- **Add to library** → toast "*[title]* is in your library" with **View**.
- If someone already owns it: "Someone in your household already owns this book. Add a second
  copy?" → **Yes, add another copy**.

**States.** Loading; error with retry; **empty**: "Found something interesting? Save it here for
later." → **Find a book**.

---

### 7.12 Discover

**Purpose.** Personal book suggestions, each with a reason, from free Open Library data.

**Header information.** Freshness: "Updated 5 minutes ago" / "Finding new picks…" / "Books picked
for you". **Refresh** action (limited to 10 per hour: "Picks were refreshed a lot just now. Try
again in a little while.").

**Sections**, each shown only when it has content, in this order of importance:

1. **Next in your series**: the next book in series you've been reading: cover, "Book 3", title,
   and where it is (On your shelf / On your wishlist / In your household) or the series name.
2. **New from authors you like**: books first published this year or last by your favourite
   authors, newest first; each with year and a **New** marker if you haven't seen it before.
   (Seeing them clears the app-wide indicator.)
3. **For you and [housemate]**: books you'd both enjoy, from the shelf (unread by both: "On your
   shelf") or from Open Library, each with the shared reason ("You both like Ursula K. Le Guin").
   Needs both people to have read or rated something.
4. **[Housemate] loved these**: books on your shelf a housemate rated 4–5 stars that you haven't
   read, with their star rating ("Already on your shelf, and you haven't read them yet").
5. **Picked for you**: the main list. Each pick: cover, title, author, year, **reason**
   ("Because you loved *The Hobbit*"), optional **Trending** or **Bestseller** badge, and:
   - **Want to read** → adds to wishlist (toast with **View**); if no edition is known, opens the
     page about the book to choose one. Errors: already owned / already on wishlist, or
     "Couldn't add that one. Try choosing an edition instead."
   - **Not for me** → never suggested again ("Got it, we won't suggest that again").
   - Tapping the book opens the page about the book.

A footnote explains what Discover uses: your ratings, reading and wishlist (and, for shared
picks, your housemate's), with details from Open Library.

**States.**
- First load: "Looking through your shelf for ideas…"
- **Not personalised yet** (nothing read or rated): explain "Mark books as read and give them
  stars, and these picks will follow your taste. For now, here's what readers love this week."
- Refreshing with no picks yet: progress.
- Never generated (source unreachable): "Couldn't reach Open Library for ideas just now. Try again
  in a little while." with retry.
- Exhausted: "That's everything for now. Rate a few more books, and new picks will appear here."

**Behaviour.** Stored picks show instantly while fresh ones are computed in the background
(recomputed when over a day old or when your ratings or lists change). The designer should show
that new picks may arrive while the view is open.

---

### 7.13 Profile (sheet) and Explore

**Explore** (a tab): your reading, looking back. A highlight card at the top takes turns (about
every seven seconds; tap a dot to choose) between your year against its goal, a book you finished
on this day in an earlier year, and one you'd like. Then tiles for Year in Books, Literary DNA,
Around the world and On this day, and your year month by month.

**Profile** (a sheet from your initials at the top of every tab):
- **Identity**: display name, @username, initial.
- **Library tools**: Import ("Goodreads, StoryGraph"), Tidy up, Export, Restore from an export.
- **Household**: name; "Shared with Sam" or "Just you for now".
- **Appearance**: Automatic (follow the system) / Light / Dark, remembered on this device and
  applied before the app first paints (no flash of the wrong theme).
- **Scanning**: "Sound when a book is found" on/off ("A soft chime. Visual confirmation always
  shows."). Default on.
- **Your data**: explanation of what's exported; **Export library** (see [7.19](#719-export)).
- **About**: version; "Book details: Open Library, with Google Books".
- **Sign out**, with confirmation: "Books saved on this phone for offline use will be removed.
  Everything is still safe in your account."

---

### 7.14 Year in Books

**Purpose.** Reflect on a year of reading; track an optional goal; see the shelf at a glance.

**Year selection.** Years that have finished books, newest first, always including the current
year. Defaults to the current year. Changing year keeps the previous content visible (dimmed)
while loading.

**Content** (when the year has books):
- **Books read** in the year (headline figure).
- **Goal**: progress "18 of 30 · 60%", or "Goal reached: 30 books"; for the current year, pace
  against an even schedule: "2 books ahead of schedule" / "Right on schedule" / "3 books behind
  schedule". Set / **Change goal** / **No goal this year**. Goal entry: whole number 1–1000, quick
  choices 12, 24, 36, 52 → "Goal set: 30 books in 2026" / "Goal cleared".
- **Pages read** (and "2 books without a page count" when relevant).
- **Average rating** with "from N ratings", or "Rate books to see this".
- **Each housemate's totals** for the year (books, pages).
- **Books each month**: 12 values; interactive, with a caption that defaults to the busiest
  month ("Busiest: March, 4 books") and describes the selected month.
- **Reading days**: a calendar of the year marking days you **started** a book, **finished one**,
  or **finished two or more** (three intensity levels), today marked, future days de-emphasised.
  Selecting a day describes it ("Sat 3 May: finished *X*; started *Y*"). Caption: "23 days with a
  book started or finished, 12 with a finish". **A list alternative** of the same days (newest
  first, linking to books) is required.
- **Highlights**: Favourite (highest rated), Longest, Shortest, First of the year, Most recent,
  each with a detail (stars, pages, date).
- **How you rated them**: count of books per star level (5 to 1).
- **Authors you read most**: ranked, only authors with more than one book.
- **What you read about**: top subjects with counts.
- **Your year in covers**: every book finished that year, most recent first.

**Your library (at a glance)**, independent of the year except "added":
- Books on the shelf (and copies, if more than books).
- For each member (you first): how many of the shelf's books they've read, as a share.
- Unread by you ("and 2 on the go"), special copies, average length in pages, books added in the
  selected year.

**Footer.** All-time totals: "212 books read, 64,000 pages." plus "5 books without a finish date
aren't in any year." when relevant.

**Rules.** A book counts in the year it was finished, in the reader's own time zone. Pages come
from the edition's page count, or Open Library's typical page count for the work.

**States.** Empty year: "Your year starts with one book" (current) / "Nothing marked read in
2023", with "Mark books as read (or import your Goodreads or StoryGraph history)…" and a link to
**Import**.

---

### 7.15 Around the world

**Purpose.** See where the authors of your books come from. No targets.

**Scope** choice: "I've read" · "[Housemate]'s read" · "Our shelf" (single-person: "Read" / "My
shelf").

**Content.**
- Headline: number of countries, "countries in the 87 books you've read".
- **World map shaded by how many books come from each country**, with a legend. Tapping a country
  selects it and reveals it in the list. A **closer view of Europe** is needed (dense small
  countries). Very small countries can't be shown on the map but appear in the list.
- **By country** list, most books first: country, a proportional bar, count; expand to show its
  books (each opens the book page).
- Footnote: "6 books by authors we couldn't place yet." and the data source (Wikidata;
  citizenship or birthplace; new authors looked up within a few minutes).

**Rules.** A book by authors from two countries counts in both. Some historical countries
(e.g. no longer existing) may be listed but not shaded.

**States.** Empty: "Nothing read yet" / "No books yet", with the corresponding explanation.
Changing scope keeps previous content dimmed while loading.

---

### 7.16 Collections

**Purpose.** Browse every tag as a themed shelf.

**Content.** Each tag: name, number of books, up to three covers (most recently tagged first).
Sorted A–Z.

**Empty.** "No collections yet. Tag a book from its page, like Classics or Summer reads, and each
tag becomes a shelf here."

### 7.17 A collection

**Content.** Name, "12 books · 9 on the shelf", the books (most recently tagged first) with your
status; books not on the shelf are visibly distinguished ("Not on the shelf"). **Filter the
Library by this tag** when any are on the shelf.

**Actions.** **Rename** (40 characters; "Renaming to a tag you already use merges the two.") → stays on
the (possibly merged) collection. **Delete** with confirmation ("The tag comes off all 12 books.
The books themselves stay where they are.") → "Deleted 'Classics'" and back to Collections.

**States.** "No such tag. It may have been renamed or deleted." with a link to all collections.

---

### 7.18 Import (Goodreads / StoryGraph)

**Purpose.** Bring in an existing reading history from a CSV export.

**Step 1: Choose.**
- How to get the file from **Goodreads** (My Books → Import and export → Export Library, then
  download) and **StoryGraph** (Manage Account → Export StoryGraph Library; arrives by email).
- What happens: read books join your reading history (counting in Year in Books and shaping
  Discover); your to-read list goes on your wishlist; nothing already in Folio is changed; it's safe
  to import the same file twice.
- **Choose the .csv file** (the device's file picker).
- Errors: "That doesn't look like a Goodreads or StoryGraph export. Choose the .csv file they
  email or download for you."; "There are no books in that file to bring in."

**Step 2: Preview.**
- Source and total ("From Goodreads · 412 books"); counts: Read, Reading now, Want to read (to your
  wishlist), With your star ratings; rows left out (did-not-finish, paused or custom shelves).
- **Put owned books on the shelf** switch (default on), shown only when some books are marked
  owned: "37 books are marked as owned. They'll be added as yours, unless your household already
  has a copy."
- **Import 412 books**; estimate "About 2 minutes. Keep Folio open while it runs."; **Choose a
  different file**.

**Step 3: Running.** Progress "120 of 412 books · finding covers and details on Open Library";
**Stop** ("Stopped. Everything imported so far is saved.").

**Step 4: Summary.** "Import finished" or "Partly imported", plus counts (only non-zero rows):
Added to your reading history; Put on the shelf; Added to your wishlist; Already in Folio, gaps
filled in; Already in Folio, nothing to add; Couldn't be imported. Note about books added without
a cover because Open Library didn't know them ("You can edit them from the book page").
- **Carry on (N books to go)** when stopped or interrupted.
- **Which ones didn't import?** (list) and **Try those again**.
- Links to **Year in Books** and **Library**.

**Rules.** The file is read on the phone; only needed fields are sent, 20 books at a time. Transient
failures are retried automatically twice; rate limiting ("That's a lot of importing in one go.
Give it a few minutes, then carry on.") or being offline stops the run so it can be resumed.
StoryGraph quarter-stars are rounded to whole stars. Existing data always wins; import only fills
gaps.

---

### 7.19 Export

From the profile sheet. Produces a versioned JSON file (`folio-<username>-<date>.json`) of: your copies
and shared copies, your reading history and ratings (including off-shelf books), your Up Next in
order, your wishlist, current loans of your and shared copies, and the household's tags on those
books. Not included: a housemate's own copies or lists, credentials.

On iPhone the system **share sheet** opens (Save to Files, AirDrop, Mail…); elsewhere the file
downloads. Busy state while preparing. Errors: "The export didn't work. Please try again." or the
offline message. Cancelling the share sheet is not an error.

---

### 7.20 Lent out

Currently reached as a library filter. The data also supports a dedicated list of **copies out on
loan, longest-out first**, each with borrower, date lent, note and owner. The designer may make
this its own view. Returning a book must be possible from wherever a loan is shown, or one step
away.

---

## 8. Key user journeys

Each journey lists the steps the design must support. "→" means the next step.

### J1. First run
Install from Safari to the Home Screen → open → **Sign in** → empty **Library** → **Scan a book**
(primary) or **Search or add by hand** (secondary). Optionally **You → Import** to bring in a
reading history, which immediately fills Year in Books and personalises Discover.

### J2. Add one book by scanning
Scan → (camera permission on first use) → point at barcode → success feedback → result decision
→ choose owner (if 2+ people) → **Add to library** → book page of the new book.

### J3. Catalogue a whole shelf (bulk)
Scan → turn on **Shelf mode** → "Which shelf is this?" → pick/enter "Study · top shelf" → scan
book after book; each: result → **Add to library** → brief confirmation → camera resumes; the
counter rises. Duplicates show "You already own this book" with no accidental second copy.
Leaving and returning later keeps shelf mode and the place.

### J4. "Do we already have this?" (in a shop)
Scan → result says it's owned (by whom) → **View book**. Or it's on a wishlist ("This is on Sam's
wishlist") → possible gift. Or it's new → **Add to wishlist** and keep scanning.

### J5. Add without a barcode
Library → **Add** → type "le guin left hand" → results → tap the book → page about the book:
- **I have it** → typical edition added → book page; or
- **I've read it** → off-shelf reading history → book page (rate it); or
- **Add to wishlist** (any edition); or
- scroll to **Editions** → pick the exact one → result decision.

### J6. Book nobody knows
Scan → "We couldn't find this book" → **Enter details by hand** (ISBN prefilled) → title etc. →
result decision → add.

### J7. Read a book from start to finish
Book page → **Reading** (start date recorded) → optionally **Track your page** → over days, update
the page (+25…) and see the progress and finish estimate → **Read** (finish date recorded; leaves
Up Next with a notice) → rate it (stars) → optionally fix dates.

### J8. Log a book read elsewhere / years ago
Search → page about the book → **I've read it** → book page → rate → **edit dates** to the real
ones. It counts in Year in Books for that year and on the map, but isn't on the shelf.

### J9. Plan and choose the next read
Up Next → reorder by priority, or **Pick our next read** → set "New to both of us", "Short",
"Bedroom" → **Pick a book** → **Pick another** until happy → **Start reading** (or add to Up Next).

### J10. Bought a wished-for book
Wishlist → **Bought it** → (any edition: scan it or choose from list, or add the shown one) →
whose? → **Add to library**. Or scan the book in the shop/at home: result says "This is on your
wishlist. Did you buy it?" → **Move to library**.

### J11. Lend and get back
Book page → manage copies → **Lend it to someone** → "Kasia" (or tap a recent borrower) → note →
**Lend**. Later: Library → **Lent out** filter → book → **Returned**.

### J12. Find where a book is
Library → search "Dune" → book page shows "Living room · shelf 2" (or "Lent to Kasia"). Or filter
**Where → Study** to see everything on that shelf; or **No place set** to tidy up.

### J13. Curate a collection
Book page → **Add a tag** → "Summer reads" (new) or pick existing → Save → tap the tag →
collection → rename or delete, or **Filter the Library by this tag**.

### J14. Get recommendations
Library → **Discover** (new-release indicator lit) → browse sections → **Want to read** for good
ones, **Not for me** for bad ones → pull fresh picks with **Refresh**.

### J15. Review the year
You → **Year in Books** → see total vs goal → explore months, reading days, highlights → switch to
a previous year → set next year's goal.

### J16. Explore the map
You → **Around the world** → switch scope to "Our shelf" → tap a country → see its books → zoom to
Europe.

### J17. Fix bad book data
Book page → **Edit details** → correct title/author/cover URL/series → Save (shared with the
household; fields marked edited) → later **Restore original details** if needed.

### J18. Remove a book
Book page → **Remove from library** → confirm (explains reading history is kept) → back to
Library. With two copies: choose which; the other stays.

### J19. Export personal data
You → **Export library** → share sheet → Save to Files.

### J20. Using Folio offline
No connection → app opens with saved data and an offline indicator → browsing works → any change
shows "You're offline. Connect to the internet to make changes."

### J21. App update
A new version is deployed → an unobtrusive "A new version of Folio is ready" with **Update** →
the app reloads only when the user chooses.

### J22. Signed out remotely
Session expires or password reset elsewhere → next request → Sign in with "You've been signed
out. Please sign in again."; offline data for that account is wiped.

---

## 9. Business rules and edge cases

### 9.1 Adding copies
- Adding a book the household already has, as a different owner, requires explicit
  confirmation of a second copy; otherwise "Someone in your household already owns this book."
- You can't add a copy you already own ("This book is already in your library."), or a second
  "Ours" ("This book is already on your shared shelf."), or a copy for a housemate who already has
  one ("They already have their own copy of this book.").
- Adding a copy removes the new owner's wish for that edition, and any "any edition" wish for the
  same work (for "Ours", everyone's).

### 9.2 Removing copies
- Removing the household's **last** copy: removes it from everyone's Up Next; keeps every
  person's read/reading status and ratings; drops "unread with no rating" states; keeps
  corrections while anyone still has the book in their history.
- A book that drops off the shelf but stays in someone's history remains reachable via its book
  page, stats, collections, etc.

### 9.3 Status, dates and progress
- Marking **Reading** sets the start date (if none). Marking **Read** sets the finish date and
  clears page progress and removes it from your Up Next. Marking **Unread** clears both dates.
- A Read book must have a finish date; start can't be after finish; dates can't be in the
  future. Only Reading/Read books have dates ("Mark the book as reading or read first.").
- An off-shelf, unrated, unwished book set to Unread leaves your history.
- Rating is independent of status and survives status changes.

### 9.4 Up Next
- Owned books only. Removed on Read or on last-copy removal. Positions are dense from 1.
- Reorders are rejected if the list changed elsewhere (see [7.9](#79-up-next)).

### 9.5 Wishlist
- Wishing for "any edition" when this edition is already wished widens the wish.
- You can't wish for a book you already own; a wish on a book a housemate then buys for
  themselves stays on your list, marked as now on the shelf (no buy links).
- "Bought it" adds as unread for the chosen owner and removes the wish in one step.

### 9.6 Loans
- One open loan per copy ("That copy is already lent out. Mark it returned first."). Lend date
  can't be in the future. Lent copies are excluded from "Pick our next read". A copy's place is
  hidden while lent.

### 9.7 Places
- Free text, up to 80 characters; whitespace normalised; case-insensitive grouping keeps the
  first spelling. "No place set" counts copies without one.

### 9.8 Tags
- 1–40 characters, up to 12 per book, case-insensitive, first spelling kept. Rename into an
  existing name merges. Delete removes from all books.

### 9.9 Corrections
- Saving a value equal to the original removes the correction. Clearing a field the source has is
  remembered as "cleared". Corrections are per household; the shared source record is never
  changed.

### 9.10 Book data quality
- Any of cover, authors, page count, description, publisher, date, language, series may be
  missing. Covers can load slowly (1–3 s) or be placeholders from the source (tiny images are
  treated as missing).
- Series and author countries arrive **in the background**, so a newly added book may gain its
  series and country minutes later.
- Discover subjects are crowd-sourced and noisy; a few picks will miss.

### 9.11 Household size
- **One person**: hide all owner choices, owner filters and markers, housemate sections, "for
  you and…" and "…loved these"; adjust wording ("My shelf", "Just you for now", "Changes only
  affect your library").
- **Two people**: the design centre. Wording uses names ("Sam's", "Both of you").
- **Three or more**: every "housemate" element repeats per member (one owner option, filter,
  Up Next, wishlist, Discover section and stats tile per person). Must not break.

### 9.12 Names and text lengths
- Titles can be very long (subtitles separate), authors can be lists ("Terry Pratchett, Neil
  Gaiman"), series names long, places and tags up to 80/40 characters, notes up to 300. Numbers
  can reach thousands (library size, pages). Designs must handle truncation gracefully and keep
  the full text available.

### 9.13 Concurrency
- Two phones can change the same household at once. Expect "someone just added this", "changed on
  another device" and "isn't in your library any more" outcomes and handle them kindly.

---

## 10. System feedback, states and messages

### 10.1 Every data view needs
- **Loading** (first load), ideally shaped like the content to come.
- **Refreshing** (stale content visible, with an indication it's updating).
- **Empty** (with a helpful next step; see each view).
- **Error** (message + retry where retry can help).
- **Offline** (cached content; see [11.3](#113-offline-behaviour)).

### 10.2 Transient confirmations
Short confirmations after actions ("Added to Up Next", "Lent to Kasia", "Welcome back, *Dune*"),
appearing for ~3 s (~5 s if they carry an action such as **View**), not blocking interaction,
never covering primary navigation. Error variants must be distinguishable from successes and
not rely on colour alone.

### 10.3 Confirmations before destructive actions
Required for: removing a copy, deleting a tag, signing out. Each states the consequence in plain
words (see the relevant views).

### 10.4 App-level status
- **Offline indicator** while there's no connection: "Offline · showing saved books".
- **Update available**: "A new version of Folio is ready" + **Update** (never auto-reloads).
- **Crash fallback**: "Something went wrong. Folio hit a problem showing this page." + **Reload
  Folio**.
- **Missing page**: "This page is missing. It may have been moved or removed." + **Go to your
  library**.

### 10.5 Generic messages
- Generic failure: "Something went wrong. Please try again."
- Server failure: "Something went wrong on our side. Please try again."
- Offline when changing: "You're offline. Connect to the internet to make changes."
- Offline when loading: "You're offline. Showing what was saved on this phone."
- Data source down: "Book details aren't available right now. Check your connection, or add the
  book by hand."

---

## 11. Platform and technical constraints

### 11.1 iPhone standalone PWA
- Installed via Safari → Share → Add to Home Screen; launches full screen, **portrait**, with its
  own icon and launch screen. Requires iOS 17+.
- Must respect **safe areas** (notch/Dynamic Island, home indicator) and both Face ID and Home
  button iPhones. Content may scroll beneath the status bar; the status bar area colour should
  follow the active theme.
- **No browser chrome**: no back button or URL bar. Every non-top-level view needs an in-app way
  back, and the iOS edge-swipe gesture should not be relied on.
- **Text inputs must be at least 16 px** (or iOS zooms the page on focus). Use appropriate
  keyboards (numeric for pages/ISBN/goal, search for search) and return-key labels.
- iOS **forgets camera permission** for Home Screen apps more readily than for Safari; users may
  be asked again after a while. Denied permission can only be fixed in iOS Settings (or by
  reinstalling), so the denied state must explain this.
- **Video may need a tap to start** (autoplay restrictions): the scanner has a "needs tap" state.
- **Audio** only works after a user gesture and is muted by the silent switch; it's optional.
- **No Web Push or badges are used.** The only "notification" is the in-app new-releases
  indicator.
- The Home Screen app has its **own cookies and storage**, separate from Safari: one sign-in per
  device.
- Wider screens (tablet, desktop) should show more items per row; the design must scale up
  gracefully but needn't be optimised for them.

### 11.2 Performance
- The **scanner** loads ~1 MB of barcode-reading code on first open, and the **map** ~100 KB of
  geography. Both are loaded only when needed, so their first open needs a brief loading state.
- The library loads 60 books at a time and continues as the user scrolls; designs must not
  depend on having the whole library at once (counts are provided separately).
- Long lists (up to thousands of books) must scroll smoothly; avoid per-item heavy effects.
- "More like this" and similar secondary content load when scrolled near.

### 11.3 Offline behaviour
- The app shell and the **last-viewed data** (library pages, book pages, lists, stats…) are kept
  on the device per account for up to 7 days, and **wiped on sign-out** (or when the app version
  changes). Search results aren't kept.
- **Changes are not queued**: every change requires a connection and fails immediately with the
  offline message.
- The signed-in identity is remembered so the app can open offline.

### 11.4 Updates
- New versions are detected hourly and whenever the app returns to the foreground. The user
  chooses when to update (see [10.4](#104-app-level-status)).

### 11.5 Book covers
- Covers are **remote images** (mostly Open Library, sometimes Google Books) stored as URLs.
  Available in medium (lists) and large (book page) sizes. Aspect ratio is roughly 2:3 but varies.
- First load is often slow (1–3 s) and some fail or return a blank pixel. **Every cover position
  needs a designed placeholder** that still identifies the book (title, author) and makes a
  cover-less shelf look intentional. Loaded covers are cached on the device.
- Cover colour is extracted on the device for the shelf representation; this is best-effort and
  must have a fallback.

### 11.6 Haptics and sound
- iPhone Safari has **no vibration API**. A system haptic tick is available on iOS 18+ only via
  an indirect technique (toggling a hidden switch control); on older iOS there is none. Haptics
  are therefore a nicety, never the only feedback.
- Current uses: scan success and rejection; drag-to-reorder start and each position change.
- A two-note **success chime** and a single low **reject tone** play on scan if sound is enabled.
- **Visual confirmation must always be present**.

### 11.7 Files and sharing
- Import uses the system **file picker** (.csv).
- Export uses the system **share sheet** where available (iPhone), else a download.
- Bookseller links open **outside the app** (Safari).

### 11.8 Data sources and their limits (affecting UX)
- **Open Library**: primary for lookups, search, works, editions, subjects, covers,
  recommendations. Free, crowd-sourced, sometimes slow or down.
- **Google Books**: fallback for missing details.
- **Wikidata**: series and author countries, in the background.
- **New York Times bestseller lists**: optional, for the Bestseller badge.
- Lookups are cached so each ISBN is fetched from outside once.
- Rate limits per user: lookups 150 / 10 min; searches 120 / 10 min; Discover refresh 10 / hour;
  sign-in 20 per network address and 10 per username / 15 min.

### 11.9 Security and privacy
- All data is private to the household; all identities come from the server session.
- No third-party analytics or trackers. External calls from the browser are limited to cover
  images and bookseller links. (A strict content security policy is in place: designs must not
  depend on third-party fonts, scripts or embeds loaded at runtime; any assets must be bundled.)

### 11.10 Device-local preferences
Remembered per device (not synced): appearance (Automatic/Light/Dark), library representation
(covers/shelf), shelf mode on/off, current shelf place, scan sound, Pick-our-next-read filters.
Everything else is synced through the account.

---

## 12. Accessibility requirements

The current product meets these; the new design must too.

1. Every interactive element has an accessible name; icon-only controls must be labelled.
2. Touch targets at least 44 × 44 pt.
3. **Every chart has a text equivalent**: monthly chart (per-month labels and a live caption),
   reading calendar (a list of days), rating distribution (per-row labels), goal and progress
   (meter semantics with values), map (a country list with counts).
4. **Drag-to-reorder has a non-drag alternative.**
5. Status (reading, read, lent, special, owner) must not be conveyed by colour alone.
6. Live regions announce changing captions, toasts, import progress and scan results.
7. Book covers in lists are decorative when the title is also present; tiles announce title,
   author and status.
8. Supports both light and dark appearance with sufficient contrast, including text over cover
   colours and over the live camera view.
9. Should respect reduced-motion preferences and larger text sizes.
10. Forms show errors next to the problem, in text, and keep the user's input.

---

## 13. Data dictionary

What the designer can rely on. "?" means it may be missing.

### 13.1 Member
| Field | Notes |
| --- | --- |
| Display name | e.g. "Alex"; first letter used as an initial |
| Username | shown as @alex |

### 13.2 Household
Name; members; app version.

### 13.3 Edition (a "book")
| Field | Notes |
| --- | --- |
| Title | always present |
| Subtitle? | |
| Authors? | display string, may list several |
| Publisher? | |
| Published? | free form: "1987", "March 1987", "1987-03-01" |
| First published year? | of the work; may be negative (BC) |
| Pages? | |
| Description? | plain text, paragraphs |
| Language? | ISO code → display name |
| Edition name? | e.g. "2nd ed." |
| Format? | e.g. "Paperback" |
| Cover? | remote image URL |
| Series? and number? | number is text ("2.5") |
| ISBN-13?, ISBN-10? | |
| Source | Open Library, Google Books or hand-entered |
| Corrected fields | which fields the household changed, plus originals |

### 13.4 Copy
Owner (member or Ours) · added by · added at · place? · special? (markings + note?) · loan?
(borrower, lent at, lent by, note?).

### 13.5 Reader state (per member)
Status · started? · finished? · rating? · page?

### 13.6 Book page extras
Copies; every member's reader state; who has it in Up Next; who wishes for it; your pace?
(pages/day, number of books); tags.

### 13.7 Library item (list)
Title, authors?, cover?, ISBN?, added at, copies (owner, place?, lent to?, special yes/no), pages?,
series?, number?, year?, your rating?, readers' statuses, in your Up Next.

### 13.8 Work (search result / page about the book)
Title, authors?, first published year?, cover?, number of editions; description?, subjects;
household owns it; on your wishlist.

### 13.9 Edition candidate
Title, subtitle?, publisher?, published?, pages?, ISBN-13?, format?, edition name?, language?,
cover?

### 13.10 Up Next entry
Position, added at, title, authors?, cover?, your status, page?, pages?

### 13.11 Wishlist entry
Added at, edition, any edition yes/no, already in the library yes/no.

### 13.12 Recommendation
- *Pick*: title, authors?, cover?, year?, reason, badge? (Trending/Bestseller).
- *New release*: title, authors?, cover?, year, reason, new yes/no.
- *Housemate loved*: book, member, rating.
- *Together*: book (on shelf or not), reason.
- *Next in series*: series, position?, title, authors?, cover?, owned, your status, on your
  wishlist.
- Plus: when generated?, personalised yes/no, refreshing yes/no; unseen new-release count.

### 13.13 Related book
Title, authors?, cover?, reason, owned, in the household, your status?

### 13.14 Series
Name; books in order (position?, title, authors?, cover?, owned, in Folio, your status, on your
wishlist).

### 13.15 Loan list
Active loans (longest out first): borrower, lent at, note?, book, owner. Recent borrower names.

### 13.16 Places
Each place with copy count (most used first); count of copies without a place.

### 13.17 Tags
Each tag: name, book count, up to 3 covers. One tag: name; books (owned yes/no, your status,
tagged at).

### 13.18 Pick
Book (title, authors?, cover?, pages?, series?, number?, places, in your Up Next) or none;
number of matches.

### 13.19 Countries
Countries (code, name, books), count of unplaced books, total books.

### 13.20 Year stats
Year; available years; goal?; books read; pages read; books without pages; average rating?;
ratings per star; books per month (12); top authors and subjects (with counts); highlights
(longest, shortest, favourite, first, latest); books finished (most recent first); undated read
books; all-time books and pages; each housemate's books and pages; activity days (date, started
titles, finished titles); library at a glance (books, copies, special, average pages?, added in
year, each member's read and reading counts).

### 13.21 Import
Parsed file: source, books (status read/reading/to-read, rating?, owned), skipped rows. Per-book
outcome: added / wishlisted / updated / unchanged / failed, whether shelved, whether matched to Open
Library or added from the file's own details.

---

## 14. Limits and thresholds

| Item | Limit |
| --- | --- |
| Rating | 1–5 whole stars |
| Page number | 0–50,000 |
| Reading goal | 1–1,000 books per year |
| Dates | 1900-01-01 to today |
| Tag name | 40 characters |
| Tags per book | 12 |
| Place | 80 characters |
| Borrower name | 80 characters |
| Loan note / special note | 300 characters |
| Password | 10+ characters (set outside the app) |
| Search | at least 2 characters |
| ISBN | 10 or 13 digits; 978/979 for 13 |
| Library page size | 60 (max 120) |
| Editions shown before "show all" | 8 |
| Place suggestions shown | 8 |
| Recent borrowers shown | 6 |
| Discover teaser on Wishlist | 8 |
| Subjects on page about the book | 6 |
| Covers per collection preview | 3 |
| Pick length bands | Short < 250 pages; Medium 250–450; Long > 450 |
| Reading pace | median of last 12 books; needs ≥ 2 |
| Discover picks | max 2 per author; ≤ ⅓ from any one favourite book |
| New releases | this year or last; drop off after ~2 years |
| Session | 30 days, renewing |
| Offline cache | 7 days, per account |
| Toast duration | ~2.8 s, ~5 s with an action |
| Scan hint duration | ~3.5 s |
| Import batch | 20 books |

---

## 15. Out of scope and future directions

### 15.1 Not in the product (do not design)
- Account sign-up, invitations, password reset or profile editing in the app.
- Social features beyond the household; public profiles; reviews.
- Queued offline changes.
- Push notifications.
- Paid services, AI-generated content, purchase or affiliate flows.
- E-books or audiobooks as distinct formats (they can be entered, but nothing is special-cased).

### 15.2 Ideas on the roadmap (leave room, don't design in detail)
These are the owner's own unbuilt ideas; a new design should not make them hard to add.
- **Reading sessions**: logging individual reading sessions (would enrich the reading calendar
  and pace).
- **Literary profile**: a visual profile of each person's tastes (genre spread, themes),
  compared across the household.
- **Deeper insights**: a monthly view, how tastes change over time, library growth over years.
- **More from the map**: where stories are *set*; recommendations that widen country spread;
  wishlist and recommendations per country.
- **Gentle challenges**: optional, low-pressure (new authors, new countries, from the unread pile,
  pre-1900).
- **Virtual bookshelf designer**: rooms → bookcases → shelves, with books in their real order.
- **New-release alerts for series** (currently only for favourite authors).

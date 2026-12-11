# Folio export format, version 1

A Folio export is one UTF-8 JSON file, made by **You → Export library** or
`GET /api/export`. It holds one person's view of the household library and is meant
to be readable by other tools. Folio 1.14 and later can restore it (**You → Restore
from an export**, merging into what's there; see the README).

The TypeScript definition is [`shared/export.ts`](../shared/export.ts). If this
document and that file disagree, the file is right.

## What's included

| Included | Not included |
| --- | --- |
| Copies you own (`"mine"`) | Copies your housemate owns |
| Copies shared by the household (`"ours"`) | Your housemate's statuses, Up Next or wishlist |
| Your reading status and star rating for every book in your reading history | Passwords, sessions, internal user or household ids |
| Your Up Next, in order | |
| Your earlier reads of books you've read more than once | |
| Your reading sessions | |
| Your notes and quotes | |
| Your wishlist | |
| Books lent out from your copies and the shared ones | |
| Full details of every book referenced, with household corrections applied | |

## Top level

```jsonc
{
  "format": "folio-export",          // always this string
  "version": 1,                      // see "Versioning" below
  "exportedAt": "2026-12-10T09:30:00.000Z",
  "appVersion": "1.0.0",             // Folio version that wrote the file
  "user": { "username": "alex", "displayName": "Alex" },
  "household": { "name": "Our Books" },
  "books": [ /* Book, each listed once */ ],
  "library": [ /* LibraryEntry */ ],
  "reading": [ /* ReadingEntry */ ],
  "pastReads": [ /* PastReadEntry */ ],
  "upNext": [ /* UpNextEntry, in order */ ],
  "wishlist": [ /* WishlistEntry */ ],
  "loans": [ /* LoanEntry */ ],
  "borrowings": [ /* BorrowingEntry */ ],
  "tags": [ /* TagEntry */ ],
  "readingSessions": [ /* ReadingSessionEntry, oldest first */ ],
  "notes": [ /* NoteEntry, oldest first */ ]
}
```

All timestamps are ISO 8601 strings in UTC. Any field marked *nullable* is `null`
when unknown, never left out.

## Book

Each book (strictly, an *edition*: a particular printing with its own ISBN) appears
once in `books`. The other lists point to it through `book`, which equals its `ref`.

| Field | Type | Notes |
| --- | --- | --- |
| `ref` | string | Identifier, unique within this file (Folio's edition id). |
| `title` | string | |
| `subtitle` | string, nullable | |
| `authors` | string, nullable | Display form, e.g. `"Terry Pratchett, Neil Gaiman"`. |
| `publisher` | string, nullable | |
| `publishedDate` | string, nullable | As given by the source: `"1987"`, `"March 1987"` or `"1987-03-01"`. |
| `pageCount` | integer, nullable | |
| `description` | string, nullable | Plain text; paragraphs separated by blank lines. |
| `language` | string, nullable | ISO 639-1 where known (`"en"`), otherwise as given. |
| `editionName` | string, nullable | E.g. `"2nd ed."` |
| `coverUrl` | string, nullable | Absolute `https` URL. The image itself is not in the file. |
| `series` | string, nullable | The series it belongs to, e.g. `"The Kingkiller Chronicle"`. Added in Folio 1.4. |
| `seriesNumber` | string, nullable | Its place in the series, e.g. `"1"` or `"2.5"`. A string, as series numbering isn't always whole. Added in Folio 1.4. |
| `isbn13` | string, nullable | 13 digits, no hyphens. |
| `isbn10` | string, nullable | 10 characters, last may be `X`. `null` for 979-prefixed ISBNs. |
| `physicalFormat` | string, nullable | E.g. `"Paperback"`. |
| `source` | `"openlibrary"` \| `"google"` \| `"manual"` | Where the details came from. |
| `openLibraryEditionId` | string, nullable | E.g. `"OL7353617M"`. |
| `openLibraryWorkId` | string, nullable | E.g. `"OL262758W"`. Only set when Open Library links the edition to a work. |
| `googleVolumeId` | string, nullable | |

The detail fields (from `title` to `seriesNumber`) include any corrections your household
made. The original source data isn't exported.

To match a book against another catalogue, try the identifiers in this order:
`isbn13`, then `openLibraryEditionId`, then `googleVolumeId`. Matching on title and
author is the last resort.

## LibraryEntry

```json
{ "book": "…ref…", "ownership": "mine", "addedAt": "2026-11-02T18:04:11.000Z", "location": "Living room · shelf 2", "special": null }
```

`ownership` is `"mine"` or `"ours"`. If the household has two copies of the same
book, one yours and one shared, both entries appear. `location` is where the copy
is kept, as you typed it, or `null`. Added in Folio 1.5.

`special` is `null` for an ordinary copy, or `{ "tags": [...], "note": "…" | null }`.
Tags are any of `"signed"`, `"first_edition"`, `"special_edition"`, `"sentimental"`
and `"gift"`; readers should ignore tags they don't know. Added in Folio 1.6.

## ReadingEntry

```json
{ "book": "…ref…", "status": "read", "startedAt": "2026-12-01T20:00:00.000Z", "finishedAt": "2026-12-09T22:15:00.000Z", "rating": 4 }
```

- `status` is `"unread"`, `"reading"`, `"read"`, `"paused"` or `"did_not_finish"`
  (the last two added in Folio 1.13). A book on the shelf without an entry here is unread.
- `startedAt` is when you last moved the book to *reading*. It is kept when you
  finish the book and cleared when you mark it *unread*.
- `finishedAt` is when you marked the book *read*, or when you stopped a book you
  didn't finish. It is `null` for any other status.

Both are nullable.

- `rating` is your star rating, a whole number from 1 to 5, or `null` if you haven't rated the book. It is kept if you change the status afterwards. Added in Folio 1.1; older files don't have this field, so treat a missing `rating` as `null`.
- `progressPage` is the page you're on, if you track it while reading; otherwise `null`. It is cleared when you finish the book. Added in Folio 1.4; treat a missing value as `null`.

Every status and rating you have is exported, including books nobody in the household
owns (reading history) and books your housemate owns. So a `reading` entry can refer
to a book with no `library` entry in your file. The book is still listed in `books`.
Before Folio 1.3, only books on the household shelf were included.

## PastReadEntry

```json
{ "book": "…ref…", "startedAt": null, "finishedAt": "2009-07-01T12:00:00.000Z", "rating": 3 }
```

An earlier time you read a book you've read again: its own dates (each nullable) and
the rating you gave it then (`null` if none). The current or latest read is the book's
`reading` entry. Added in Folio 1.14; older files don't have `pastReads`, so treat a
missing array as empty.

## UpNextEntry

```json
{ "book": "…ref…", "position": 1, "addedAt": "2026-12-05T08:12:00.000Z" }
```

The array is in reading order. `position` starts at 1 (read next) and has no gaps.

## WishlistEntry

```json
{ "book": "…ref…", "addedAt": "2026-10-20T12:00:00.000Z", "anyEdition": true }
```

`anyEdition` is `true` when you want the book in any edition; `book` is then just a
typical edition standing for it. Added in Folio 1.6; treat a missing value as `false`.

## LoanEntry

```json
{ "book": "…ref…", "borrower": "Kasia", "lentAt": "2026-11-28T18:00:00.000Z", "note": "Back after Christmas" }
```

A copy that is lent out right now (returned loans aren't exported). Only your own and
shared copies are included. `note` is nullable. Added in Folio 1.3; older files don't
have `loans`, so treat a missing array as empty.

## BorrowingEntry

```json
{ "book": "…ref…", "lender": "Central Library", "borrowedAt": "2026-12-01T10:00:00.000Z", "dueOn": "2026-12-22", "returnedAt": null, "note": null }
```

A book you borrowed from a library or a friend, given back or not. `dueOn` is a day
(`YYYY-MM-DD`, no time zone) and nullable; `returnedAt` and `note` are nullable. Added
in Folio 1.15; older files don't have `borrowings`, so treat a missing array as empty.

## TagEntry

```json
{ "book": "…ref…", "tags": ["Classics", "Summer reads"] }
```

The household's tags on a book, A to Z. Tags are shared by everyone in the household,
so only books already in this export are listed, with every tag on them. Added in
Folio 1.7; older files don't have `tags`, so treat a missing array as empty.

## ReadingSessionEntry

```json
{ "book": "…ref…", "day": "2026-12-09", "startPage": 112, "endPage": 148, "minutes": 40 }
```

A day you read a book: at most one per book and day. `day` is the date in your own
time zone when you read (not a UTC timestamp). `startPage` is where you began that
day, or `null` when Folio doesn't know; `endPage` is where you stopped. `minutes` is
how long you read, if you said, else `null`. Added in Folio 1.10; older files don't
have `readingSessions`, so treat a missing array as empty.

## NoteEntry

```json
{ "book": "…ref…", "kind": "quote", "text": "It was a pleasure to burn.", "page": 1, "createdAt": "2026-12-11T20:00:00.000Z", "updatedAt": "2026-12-11T20:00:00.000Z" }
```

One of your own notes on a book (`kind` `"note"`) or a favourite quote (`"quote"`).
`page` is the page a quote is on, or `null`. Your housemate's notes aren't included.
Added in Folio 1.13; older files don't have `notes`, so treat a missing array as empty.

## Versioning

- `version` changes only for **breaking** changes: renaming or removing a field, or
  changing a field's meaning or type.
- **Adding** fields doesn't change the version. Readers should ignore fields they
  don't recognise.
- A future Folio will keep reading older versions.
- A reader should check `format === "folio-export"` and refuse versions it doesn't
  know.

## Privacy

The file contains your reading history and the household's name. Treat it like
any personal document. It contains no credentials and can't be used to sign in.

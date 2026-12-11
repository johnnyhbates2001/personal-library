import { describe, expect, it } from 'vitest'
import { parseCsv, parseImport, splitSeries } from './importCsv'

// Trimmed real export headers (Goodreads has more columns; these are the ones Folio reads).
const GOODREADS = [
  'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies',
  '5907,"The Hobbit, or There and Back Again","J.R.R. Tolkien","Tolkien, J.R.R.","","=""0261102214""","=""9780261102217""",5,4.29,HarperCollins,Paperback,310,1995,1937,2024/02/11,2023/12/01,,,read,"Loved it,\nagain",,,2,1',
  '1,"Mistborn: The Final Empire (Mistborn, #1)",Brandon Sanderson,"Sanderson, Brandon",,"=""""","=""""",0,4.47,Tor,Paperback,541,2006,2006,,2024/01/02,to-read,to-read (#3),to-read,,,,0,0',
  '2,Dune,Frank Herbert,"Herbert, Frank",,"=""0441172717""","=""9780441172719""",3,4.27,Ace,Paperback,,1990,1965,,2024/03/01,currently-reading,,currently-reading,,,,0,0',
  '3,Abandoned,Someone,,,,,0,3,,,,,,,2024/03/01,did-not-finish,,did-not-finish,,,,0,0',
].join('\r\n')

const STORYGRAPH = [
  'Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Moods,Pace,Character- or Plot-Driven?,Strong Character Development?,Loveable Characters?,Diverse Characters?,Flawed Characters?,Star Rating,Review,Content Warnings,Content Warning Description,Tags,Owned?',
  'Piranesi,Susanna Clarke,,9781526622419,paperback,read,2024/01/01,2024/01/20,2024/01/05-2024/01/20,1,mysterious,medium,Plot,,,,,4.25,,,,,Yes',
  'Babel,R.F. Kuang,,UID-abc123,hardcover,to-read,2024/01/01,,,0,,,,,,,,,,,,,No',
  'Paused One,Someone,,,,paused,2024/01/01,,,0,,,,,,,,,,,,,No',
].join('\n')

describe('CSV parsing', () => {
  it('handles quotes, doubled quotes, commas and line breaks inside fields', () => {
    expect(parseCsv('a,"b, c","say ""hi""","line\none"\r\n\r\n1,2,3,4')).toEqual([
      ['a', 'b, c', 'say "hi"', 'line\none'],
      ['1', '2', '3', '4'],
    ])
  })

  it('ignores a byte-order mark', () => {
    expect(parseCsv('\ufeffTitle\nx')).toEqual([['Title'], ['x']])
  })
})

describe('Goodreads exports', () => {
  const parsed = parseImport(GOODREADS)

  it('reads shelves, ratings, dates, ISBNs and owned copies', () => {
    expect(parsed.source).toBe('goodreads')
    expect(parsed.skipped).toBe(0)
    expect(parsed.books[0]).toEqual({
      title: 'The Hobbit, or There and Back Again',
      authors: 'J.R.R. Tolkien',
      isbn13: '9780261102217',
      status: 'read',
      rating: 5,
      finishedAt: '2024-02-11',
      owned: true,
      pageCount: 310,
      publisher: 'HarperCollins',
      year: 1937,
      series: null,
      seriesNumber: null,
      readCount: 2,
    })
    expect(parsed.books[1]).toMatchObject({ title: 'Mistborn: The Final Empire', series: 'Mistborn', seriesNumber: '1', isbn13: null, status: 'to-read', rating: null, owned: false })
    expect(parsed.books[2]).toMatchObject({ title: 'Dune', isbn13: '9780441172719', status: 'reading', rating: 3, finishedAt: null, pageCount: null })
    // Did-not-finish is kept (that row has no date read).
    expect(parsed.books[3]).toMatchObject({ title: 'Abandoned', status: 'did_not_finish', finishedAt: null })
  })
})

describe('StoryGraph exports', () => {
  const parsed = parseImport(STORYGRAPH)

  it('rounds quarter stars and reads owned', () => {
    expect(parsed.source).toBe('storygraph')
    expect(parsed.skipped).toBe(0)
    expect(parsed.books[0]).toMatchObject({ title: 'Piranesi', authors: 'Susanna Clarke', isbn13: '9781526622419', rating: 4, finishedAt: '2024-01-20', owned: true })
    // StoryGraph's own ids aren't ISBNs.
    expect(parsed.books[1]).toMatchObject({ title: 'Babel', isbn13: null, status: 'to-read', owned: false })
    expect(parsed.books[2]).toMatchObject({ title: 'Paused One', status: 'paused' })
  })
})

describe('other files', () => {
  it('are refused with a helpful message', () => {
    expect(() => parseImport('Name,Email\nA,b@c')).toThrow(/Goodreads or StoryGraph/)
    expect(() => parseImport('')).toThrow(/Goodreads or StoryGraph/)
  })

  it('takes the series out of titles', () => {
    expect(splitSeries('The Way of Kings (The Stormlight Archive, #1)')).toEqual({ title: 'The Way of Kings', series: 'The Stormlight Archive', seriesNumber: '1' })
    expect(splitSeries('Leviathan Wakes (The Expanse #1.5)')).toEqual({ title: 'Leviathan Wakes', series: 'The Expanse', seriesNumber: '1.5' })
    expect(splitSeries('The Hobbit (Illustrated)')).toEqual({ title: 'The Hobbit (Illustrated)', series: null, seriesNumber: null })
  })
})

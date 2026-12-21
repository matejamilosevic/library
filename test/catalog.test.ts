import { describe, expect, it } from 'vitest';
import { branchSummary, findBookByIsbn, getBook, listBooks, listBranches } from '../src/catalog.js';

function titlesFor(query?: string): string[] {
  return listBooks(query).map((book) => book.title);
}

describe('catalog', () => {
  it('lists seeded titles', () => {
    const titles = listBooks().map((book) => book.title);
    expect(titles).toContain('The Odyssey');
    expect(titles).toContain('Pride and Prejudice');
  });

  it('finds a book by dashed ISBN', () => {
    expect(findBookByIsbn('978-0-14-044913-6')?.id).toBe('b-1');
    expect(getBook('b-1')?.author).toBe('Homer');
  });

  it('searches by title, author, and dashed or undashed ISBN', () => {
    expect(titlesFor('Odyssey')).toEqual(['The Odyssey']);
    expect(titlesFor('  oDySs ')).toEqual(['The Odyssey']);
    expect(titlesFor('Austen')).toEqual(['Pride and Prejudice']);
    expect(titlesFor('978-0-14-044913-6')).toEqual(['The Odyssey']);
    expect(titlesFor('9780140449136')).toEqual(['The Odyssey']);
  });

  it('returns every title for a blank search and none for an unmatched one', () => {
    for (const blank of [undefined, '', '   ']) expect(titlesFor(blank)).toHaveLength(4);
    expect(titlesFor('NonexistentTitleQuery99')).toEqual([]);
    expect(titlesFor('-')).toEqual([]);
  });

  it('gives every title a shelf location and a count for each branch', () => {
    for (const book of listBooks()) {
      expect(book.shelfLocation).toMatch(/^Shelf /);
      expect(book.branches.map((entry) => entry.branch)).toEqual(listBranches());
      expect(book.branches.reduce((sum, entry) => sum + entry.totalCopies, 0)).toBe(book.copies);
    }
    expect(branchSummary({ branch: 'Central', totalCopies: 10, freeCopies: 6 })).toBe('10 books, 6 free');
    expect(getBook('b-1')?.branches.map(branchSummary)).toEqual(['2 books, 2 free', '0 books, 0 free', '0 books, 0 free']);
    expect(getBook('b-1')?.coverThumbnail).toMatch(/^https:/);
    expect(getBook('b-2')?.coverThumbnail).toBeNull();
  });

  it('narrows availability to one branch without dropping titles', () => {
    const north = listBooks('', 'North');
    expect(north).toHaveLength(4);
    expect(north.find((book) => book.id === 'b-1')?.branches).toEqual([
      { branch: 'North', totalCopies: 0, freeCopies: 0 },
    ]);
    expect(north.find((book) => book.id === 'b-2')?.branches).toEqual([
      { branch: 'North', totalCopies: 1, freeCopies: 1 },
    ]);
  });
});

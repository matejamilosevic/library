import { committedCopies } from './loans.js';
import type { Book, BookId, BranchInventory } from './types.js';

const BRANCHES = ['Central', 'North', 'West'] as const;

function ownedBy(copies: Partial<Record<(typeof BRANCHES)[number], number>>): BranchInventory[] {
  return BRANCHES.map((branch) => {
    const totalCopies = copies[branch] ?? 0;
    return { branch, totalCopies, freeCopies: totalCopies };
  });
}

const books = new Map<BookId, Book>([
  [
    'b-1',
    {
      id: 'b-1',
      isbn: '9780140449136',
      title: 'The Odyssey',
      author: 'Homer',
      copies: 2,
      coverThumbnail: 'https://covers.openlibrary.org/b/isbn/9780140449136-M.jpg',
      shelfLocation: 'Shelf A-12',
      branches: ownedBy({ Central: 2 }),
    },
  ],
  [
    'b-2',
    {
      id: 'b-2',
      isbn: '9780141439518',
      title: 'Pride and Prejudice',
      author: 'Jane Austen',
      copies: 1,
      coverThumbnail: null,
      shelfLocation: 'Shelf B-04',
      branches: ownedBy({ North: 1 }),
    },
  ],
  [
    'b-3',
    {
      id: 'b-3',
      isbn: '9780553382563',
      title: 'A Short History of Nearly Everything',
      author: 'Bill Bryson',
      copies: 3,
      // The seeded ISBN above belongs to a different book, so this cover uses the title's own edition.
      coverThumbnail: 'https://covers.openlibrary.org/b/isbn/9780767908184-M.jpg',
      shelfLocation: 'Shelf C-21',
      branches: ownedBy({ North: 1, West: 2 }),
    },
  ],
  [
    'b-4',
    {
      id: 'b-4',
      isbn: '9780141439471',
      title: 'Frankenstein',
      author: 'Mary Shelley',
      copies: 1,
      coverThumbnail: 'https://covers.openlibrary.org/b/isbn/9780141439471-M.jpg',
      shelfLocation: 'Shelf D-07',
      branches: ownedBy({ West: 1 }),
    },
  ],
]);

function normalizeIsbn(isbn: string): string {
  return isbn.replace(/[-\s]/g, '').toLowerCase();
}

function matchesQuery(book: Book, query: string): boolean {
  const needle = query.toLowerCase();
  const isbnNeedle = normalizeIsbn(query);
  return (
    book.title.toLowerCase().includes(needle) ||
    book.author.toLowerCase().includes(needle) ||
    // A query of only dashes leaves nothing to compare, and every ISBN contains the empty string.
    (isbnNeedle !== '' && normalizeIsbn(book.isbn).includes(isbnNeedle))
  );
}

// Seeded records say what each branch owns. What is free depends on who has copies now, so it is worked out per read.
function withFreeCopies(book: Book): Book {
  const committed = committedCopies(book.id);
  return {
    ...book,
    branches: book.branches.map((entry) => ({
      ...entry,
      freeCopies: Math.max(0, entry.totalCopies - (committed.get(entry.branch) ?? 0)),
    })),
  };
}

export function listBranches(): string[] {
  return [...BRANCHES];
}

export function listBooks(query = '', branch?: string): Book[] {
  const needle = query.trim();
  return [...books.values()]
    .filter((book) => needle === '' || matchesQuery(book, needle))
    .map(withFreeCopies)
    .map((book) =>
      branch ? { ...book, branches: book.branches.filter((entry) => entry.branch === branch) } : book,
    );
}

export function getBook(bookId: BookId): Book | undefined {
  const book = books.get(bookId);
  return book ? withFreeCopies(book) : undefined;
}

export function findBookByIsbn(isbn: string): Book | undefined {
  const needle = normalizeIsbn(isbn);
  const book = [...books.values()].find((candidate) => normalizeIsbn(candidate.isbn) === needle);
  return book ? withFreeCopies(book) : undefined;
}

export function bestStockedBranch(branches: BranchInventory[]): BranchInventory | undefined {
  return branches.reduce<BranchInventory | undefined>(
    (best, entry) => (entry.freeCopies > (best?.freeCopies ?? 0) ? entry : best),
    undefined,
  );
}

export function branchSummary(entry: BranchInventory): string {
  return `${entry.totalCopies} books, ${entry.freeCopies} free`;
}

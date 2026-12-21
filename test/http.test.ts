import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayIsoDate } from '../src/holds.js';
import { handleRequest } from '../src/http.js';
import { availableCopies, checkout, physicalAvailableCopies, resetLoansForTests } from '../src/loans.js';
import {
  getAccountsFilePath,
  reloadAccountsFromDisk,
  resetAccountsForTests,
  resetRateLimitsForTests,
  resetSessionsForTests,
  revokeSession,
} from '../src/members.js';
import { startServer } from '../src/server.js';
import { processTransferExpirations } from '../src/transfers.js';
import { authHeaders } from './session.js';
import type { Hold, Loan, MemberAccount, MemberAccountPublic, Reservation, Transfer } from '../src/types.js';

type BranchView = { branch: string; totalCopies: number; freeCopies: number; summary: string };
type BookView = {
  id: string;
  title: string;
  copies: number;
  availableCopies: number;
  holdEligible: boolean;
  coverThumbnail: string | null;
  shelfLocation: string;
  branches: BranchView[];
};

function listedBook(body: unknown, bookId: string): BookView | undefined {
  const books = (body as { books: BookView[] }).books;
  return books.find((book) => book.id === bookId);
}

function detailBook(body: unknown): BookView {
  return (body as { book: BookView }).book;
}

describe('http', () => {
  beforeEach(() => {
    resetLoansForTests();
  });

  it('lists books', () => {
    const result = handleRequest('GET', '/books');
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ books: expect.any(Array) });
  });

  it('checks out and returns through HTTP', () => {
    const created = handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-1' }, authHeaders('m-1'));
    expect(created.status).toBe(201);
    const loanId = (created.body as { loan: { id: string } }).loan.id;
    const returned = handleRequest('POST', `/loans/${loanId}/return`, undefined, authHeaders('m-1'));
    expect(returned.status).toBe(200);
  });

  it('checks out for the signed-in member when the body includes her email', () => {
    const created = handleRequest(
      'POST',
      '/loans',
      {
        bookId: 'b-3',
        email: 'ada@library.test',
      },
      authHeaders('m-1'),
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ loan: { bookId: 'b-3', memberId: 'm-1' } });
  });

  it('reports on-shelf copies when every copy is present', () => {
    const list = handleRequest('GET', '/books');
    const detail = handleRequest('GET', '/books/b-1');

    expect(list.status).toBe(200);
    expect(listedBook(list.body, 'b-1')).toMatchObject({ copies: 2, availableCopies: 2 });
    expect(detail.status).toBe(200);
    expect(detailBook(detail.body)).toMatchObject({ id: 'b-1', copies: 2, availableCopies: 2 });
  });

  it('reports zero available copies when every owned copy is checked out', () => {
    const loan = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));
    expect(loan.status).toBe(201);

    const list = handleRequest('GET', '/books');
    const detail = handleRequest('GET', '/books/b-2');

    expect(list.status).toBe(200);
    expect(listedBook(list.body, 'b-2')).toMatchObject({ copies: 1, availableCopies: 0 });
    expect(detail.status).toBe(200);
    expect(detailBook(detail.body)).toMatchObject({ id: 'b-2', copies: 1, availableCopies: 0 });
  });
});

function drainCopies(bookId: string, memberId = 'm-2') {
  while (physicalAvailableCopies(bookId) > 0) {
    checkout({ bookId, memberId });
  }
}

function deskPage() {
  const result = handleRequest('GET', '/');
  expect(result.status).toBe(200);
  expect(result.headers).toEqual({ 'content-type': 'text/html; charset=utf-8' });
  return result.body as string;
}

function loanFrom(body: unknown): Loan {
  return (body as { loan: Loan }).loan;
}

function holdFrom(body: unknown): Hold {
  return (body as { hold: Hold }).hold;
}

function reservationFrom(body: unknown): Reservation {
  return (body as { reservation: Reservation }).reservation;
}

describe('library desk', () => {
  beforeEach(() => {
    resetLoansForTests();
  });

  it('serves sign-in and sign-up forms with live copy counts', () => {
    const html = deskPage();

    expect(html).toContain('id="signin-form"');
    expect(html).toContain('id="signin-username"');
    expect(html).toContain('id="signin-password"');
    expect(html).toContain('type="password"');
    expect(html).toContain('id="signup-form"');
    expect(html).toContain('id="signup-username"');
    expect(html).toContain('id="signup-password"');
    expect(html).not.toContain('<select id="member">');
    expect(html).not.toContain('value="m-1"');
    expect(html).not.toContain('value="m-2"');
    expect(html).not.toContain('value="m-3"');
    expect(html).not.toContain('Ada Lovelace');
    expect(html).not.toContain('Alan Turing');
    expect(html).not.toContain('Grace Hopper');
    expect(html).not.toContain('localStorage');
    expect(html).toContain('The Odyssey');
    expect(html).toContain('data-book-id="b-1"');
    expect(html).toContain('data-available="2"');
    expect(html).toContain('2 copies available');
    expect(html).toContain('Pride and Prejudice');
    expect(html).toContain('data-book-id="b-2"');
    expect(html).toContain('1 copy available');
    expect(html).toContain('A Short History of Nearly Everything');
    expect(html).toContain('data-book-id="b-3"');
    expect(html).toContain('data-available="3"');
    expect(html).toContain('Frankenstein');
    expect(html).toContain('data-book-id="b-4"');
    expect(html).toContain('No current loans.');
    expect(html).toContain('No active waitlist items.');
    expect(html).toContain('You can have at most 3 active holds.');
    expect(html).toContain('You already have a hold on this title.');
    expect(html).toContain('You already have a reservation on this title.');
    expect(html).toContain('hold.expiresAt');
    expect(html).not.toContain('reservation.expiresAt');
  });

  it('shows the author beside each catalog title before sign-in', () => {
    const html = deskPage();

    expect(html).toContain(
      '<tr><th>Cover</th><th>Title</th><th>Author</th><th>Available</th><th>Shelf</th><th>Branches</th><th></th></tr>',
    );
    expect(html).toContain('<td>The Odyssey</td><td class="author">Homer</td><td class="available" data-available="2">');
    expect(html).toContain('<td>Pride and Prejudice</td><td class="author">Jane Austen</td>');
    expect(html).toContain('<td>A Short History of Nearly Everything</td><td class="author">Bill Bryson</td>');
    expect(html).toContain('<td>Frankenstein</td><td class="author">Mary Shelley</td>');
    expect(html).toContain('escapeHtml(book.author)');
    expect(html).toContain('.author { white-space: normal; }');
    expect(html.indexOf('<h2>Catalog</h2>')).toBeGreaterThan(html.indexOf('id="patron-view"'));
    expect(html.indexOf('id="patron-activity"')).toBeGreaterThan(html.indexOf('<h2>Catalog</h2>'));
    expect(html.slice(html.indexOf('id="patron-activity"'), html.indexOf('<h2>Loans</h2>'))).toContain('hidden');
    expect(html).not.toContain('<th>ISBN</th>');
  });

  it('displays the updated welcome line directly under the Library desk heading', () => {
    const html = deskPage();

    expect(html).toMatch(
      /<h1>Library desk<\/h1>\s*<p class="lede">Sign in to borrow a book, return it, or join the waitlist\.<\/p>/,
    );
    expect(html).not.toContain('Sign in to borrow, return, and wait for a copy.');
  });

  it('keeps the welcome sentence in the lede without changing other desk copy', () => {
    const html = deskPage();
    const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? '';
    const welcome = 'Sign in to borrow a book, return it, or join the waitlist.';

    expect(html.match(/<h1>([^<]*)<\/h1>/)?.[1]).toBe('Library desk');
    expect(html.split(welcome)).toHaveLength(2);
    expect(style).not.toContain(welcome);
    expect(script).not.toContain(welcome);
    expect(html).toContain('<h2>Sign in</h2>');
    expect(html).toContain('<h2>Create an account</h2>');
    expect(html).toContain('id="signin-form"');
    expect(html).toContain('id="signup-form"');
    expect(html).toContain('>Sign in</button>');
    expect(html).toContain('>Create account</button>');
    expect(html).toContain('>Sign out</button>');
    expect(html).toContain('>Check out</button>');
    expect(html).toContain('<h2>Catalog</h2>');
    expect(html).toContain('<h2>Loans</h2>');
    expect(html).toContain('<h2>Holds and reservations</h2>');
    expect(style).toContain('@media (max-width: 640px)');
  });

  it('loads the signed-in member loans and holds', () => {
    handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-2' }, authHeaders('m-2'));
    drainCopies('b-4', 'm-3');
    handleRequest('POST', '/holds', { bookId: 'b-4', memberId: 'm-2' }, authHeaders('m-2'));

    const loans = handleRequest('GET', '/members/m-2/loans', undefined, authHeaders('m-2'));
    const holds = handleRequest('GET', '/members/m-2/holds', undefined, authHeaders('m-2'));
    const reservations = handleRequest('GET', '/members/m-2/reservations', undefined, authHeaders('m-2'));

    expect(loans.status).toBe(200);
    expect(loans.body).toMatchObject({ loans: [expect.objectContaining({ bookId: 'b-1', memberId: 'm-2' })] });
    expect(holds.status).toBe(200);
    expect(holds.body).toMatchObject({ holds: [expect.objectContaining({ bookId: 'b-4', status: 'waiting' })] });
    expect(reservations.status).toBe(200);
    expect(reservations.body).toEqual({ reservations: [] });
    expect(deskPage()).toContain("fetch('/members/' + memberId + '/loans', { headers: activityHeaders })");
    expect(deskPage()).toContain("Authorization: 'Bearer ' + authToken");
  });

  it('returns empty loans, holds, and reservations for a member with none', () => {
    expect(handleRequest('GET', '/members/m-3/loans', undefined, authHeaders('m-3')).body).toEqual({ loans: [] });
    expect(handleRequest('GET', '/members/m-3/holds', undefined, authHeaders('m-3')).body).toEqual({ holds: [] });
    expect(handleRequest('GET', '/members/m-3/reservations', undefined, authHeaders('m-3')).body).toEqual({ reservations: [] });
    expect(handleRequest('GET', '/members/m-3/notifications', undefined, authHeaders('m-3'))).toEqual({
      status: 200,
      body: { notifications: [] },
    });
  });

  it('returns loan return reminders alongside hold notifications', () => {
    const borrowed = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));
    handleRequest('POST', '/holds', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));
    handleRequest('POST', `/loans/${loanFrom(borrowed.body).id}/return`, undefined, authHeaders('m-2'));
    const created = handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-1' }, authHeaders('m-1'));
    const loan = loanFrom(created.body);
    loan.dueAt = todayIsoDate(10);

    expect(handleRequest('GET', '/members/m-1/loans', undefined, authHeaders('m-1')).status).toBe(200);
    const first = handleRequest('GET', '/members/m-1/notifications', undefined, authHeaders('m-1'));
    const second = handleRequest('GET', '/members/m-1/notifications', undefined, authHeaders('m-1'));
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const notifications = (second.body as { notifications: Array<Record<string, unknown>> }).notifications;
    expect(notifications.filter((notification) => notification.bookId === 'b-2' && notification.holdId)).toHaveLength(1);
    const reminders = notifications.filter((notification) => notification.kind === 'loan_reminder');
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      kind: 'loan_reminder',
      loanId: loan.id,
      bookId: 'b-1',
      dueAt: loan.dueAt,
      thresholdDays: 10,
    });
    expect(String(reminders[0]?.message)).toContain(loan.dueAt);
  });

  it('rejects missing and invalid notification sessions', () => {
    expect(handleRequest('GET', '/members/m-1/notifications')).toEqual({
      status: 401,
      body: { error: 'unauthorized' },
    });
    expect(handleRequest('GET', '/members/m-1/notifications', undefined, { authorization: 'Bearer not-a-token' })).toEqual({
      status: 401,
      body: { error: 'unauthorized' },
    });
  });

  it('refuses another member reading loan return reminders', () => {
    const created = handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-2' }, authHeaders('m-2'));
    loanFrom(created.body).dueAt = todayIsoDate(5);
    expect(handleRequest('GET', '/members/m-2/notifications', undefined, authHeaders('m-1'))).toEqual({
      status: 403,
      body: { error: 'forbidden' },
    });
  });

  it('checks out a copy for 60 days and decrements availability', () => {
    const created = handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-1' }, authHeaders('m-1'));
    const loan = loanFrom(created.body);

    expect(created.status).toBe(201);
    expect(loan.dueAt).toBe(todayIsoDate(60));
    expect(handleRequest('GET', '/books/b-1').body).toMatchObject({ availableCopies: 1 });
    expect(handleRequest('GET', '/members/m-1/loans', undefined, authHeaders('m-1')).body).toMatchObject({
      loans: [expect.objectContaining({ id: loan.id, bookId: 'b-1', dueAt: todayIsoDate(60), returnedAt: null })],
    });
    expect(deskPage()).toContain('data-available="1"');
  });

  it('returns a loan and restores availability', () => {
    const created = handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-1' }, authHeaders('m-1'));
    const returned = handleRequest('POST', `/loans/${loanFrom(created.body).id}/return`, undefined, authHeaders('m-1'));

    expect(returned.status).toBe(200);
    expect(loanFrom(returned.body).returnedAt).toBe(todayIsoDate());
    expect(handleRequest('GET', '/books/b-1').body).toMatchObject({ availableCopies: 2 });
  });

  it('places a waiting hold when no copies remain', () => {
    handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));

    const created = handleRequest('POST', '/holds', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));

    expect(created.status).toBe(201);
    expect(holdFrom(created.body).status).toBe('waiting');
    expect(handleRequest('GET', '/members/m-2/holds', undefined, authHeaders('m-2')).body).toMatchObject({
      holds: [expect.objectContaining({ bookId: 'b-2', status: 'waiting' })],
    });
  });

  it('notifies a waiting hold with a 7-day pickup deadline when the copy is returned', () => {
    const loan = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));
    handleRequest('POST', '/holds', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));

    const returned = handleRequest('POST', `/loans/${loanFrom(loan.body).id}/return`, undefined, authHeaders('m-1'));

    expect(returned.status).toBe(200);
    expect(handleRequest('GET', '/members/m-2/holds', undefined, authHeaders('m-2')).body).toMatchObject({
      holds: [expect.objectContaining({ bookId: 'b-2', status: 'notified', expiresAt: todayIsoDate(7) })],
    });
  });

  it('picks up a notified hold as a 60-day loan', () => {
    const loan = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));
    handleRequest('POST', '/holds', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));
    handleRequest('POST', `/loans/${loanFrom(loan.body).id}/return`, undefined, authHeaders('m-1'));

    const pickup = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));

    expect(pickup.status).toBe(201);
    expect(loanFrom(pickup.body)).toMatchObject({
      bookId: 'b-2',
      memberId: 'm-2',
      dueAt: todayIsoDate(60),
      returnedAt: null,
    });
    expect(handleRequest('GET', '/members/m-2/holds', undefined, authHeaders('m-2')).body).toMatchObject({
      holds: [expect.objectContaining({ status: 'fulfilled' })],
    });
  });

  it('rejects a fourth active hold', () => {
    drainCopies('b-1');
    drainCopies('b-2');
    drainCopies('b-3');
    drainCopies('b-4');
    handleRequest('POST', '/holds', { bookId: 'b-1', memberId: 'm-1' }, authHeaders('m-1'));
    handleRequest('POST', '/holds', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));
    handleRequest('POST', '/holds', { bookId: 'b-3', memberId: 'm-1' }, authHeaders('m-1'));

    const rejected = handleRequest('POST', '/holds', { bookId: 'b-4', memberId: 'm-1' }, authHeaders('m-1'));

    expect(rejected.status).toBe(409);
    expect(rejected.body).toEqual({ error: 'hold_limit_exceeded' });
  });

  it('rejects a duplicate hold', () => {
    drainCopies('b-2');
    handleRequest('POST', '/holds', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));

    const rejected = handleRequest('POST', '/holds', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));

    expect(rejected.status).toBe(409);
    expect(rejected.body).toEqual({ error: 'duplicate_hold' });
  });

  it('lists a member reservations and rejects an unknown member', () => {
    handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));
    handleRequest('POST', '/reservations', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));

    const listed = handleRequest('GET', '/members/m-1/reservations', undefined, authHeaders('m-1'));
    const missing = handleRequest('GET', '/members/m-999/reservations', undefined, authHeaders('m-999'));

    expect(listed.status).toBe(200);
    expect(listed.headers).toBeUndefined();
    expect(listed.body).toMatchObject({
      reservations: [expect.objectContaining({ bookId: 'b-2', memberId: 'm-1', status: 'pending' })],
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'member_not_found' });
  });

  it('picks up a held reservation without inventing a pickup deadline', () => {
    const loan = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));
    const reserved = handleRequest('POST', '/reservations', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));
    expect(reservationFrom(reserved.body).status).toBe('pending');
    handleRequest('POST', `/loans/${loanFrom(loan.body).id}/return`, undefined, authHeaders('m-2'));

    const held = handleRequest('GET', '/members/m-1/reservations', undefined, authHeaders('m-1'));
    const reservation = (held.body as { reservations: Reservation[] }).reservations[0];
    expect(reservation).toMatchObject({ bookId: 'b-2', status: 'held' });
    expect(reservation).not.toHaveProperty('expiresAt');

    const pickup = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));

    expect(pickup.status).toBe(201);
    expect(loanFrom(pickup.body).dueAt).toBe(todayIsoDate(60));
    expect(handleRequest('GET', '/members/m-1/reservations', undefined, authHeaders('m-1')).body).toMatchObject({
      reservations: [expect.objectContaining({ status: 'fulfilled' })],
    });
  });

  it('walks checkout, hold, return, and pickup from the desk routes', () => {
    expect(deskPage()).toContain('Library desk');

    const loan = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-1' }, authHeaders('m-1'));
    expect(loan.status).toBe(201);
    expect(loanFrom(loan.body).dueAt).toBe(todayIsoDate(60));
    expect(handleRequest('GET', '/books/b-2').body).toMatchObject({ availableCopies: 0 });

    const hold = handleRequest('POST', '/holds', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));
    expect(holdFrom(hold.body).status).toBe('waiting');

    handleRequest('POST', `/loans/${loanFrom(loan.body).id}/return`, undefined, authHeaders('m-1'));
    expect(handleRequest('GET', '/members/m-2/holds', undefined, authHeaders('m-2')).body).toMatchObject({
      holds: [expect.objectContaining({ status: 'notified', expiresAt: todayIsoDate(7) })],
    });

    const pickup = handleRequest('POST', '/loans', { bookId: 'b-2', memberId: 'm-2' }, authHeaders('m-2'));
    expect(loanFrom(pickup.body)).toMatchObject({ memberId: 'm-2', bookId: 'b-2', dueAt: todayIsoDate(60) });
    expect(handleRequest('GET', '/members/m-2/holds', undefined, authHeaders('m-2')).body).toMatchObject({
      holds: [expect.objectContaining({ status: 'fulfilled' })],
    });
    expect(handleRequest('GET', '/members/m-2/loans', undefined, authHeaders('m-2')).body).toMatchObject({
      loans: [expect.objectContaining({ bookId: 'b-2', returnedAt: null })],
    });
  });
});

type FetchCall = {
  method: string;
  pathname: string;
  search: string;
  headers: Record<string, string>;
  body?: unknown;
  status: number;
};

type DeskWindow = {
  window: Window;
  calls: FetchCall[];
};

function headerRecord(init: HeadersInit | undefined): Record<string, string> {
  if (!init) return {};
  if (Array.isArray(init)) return Object.fromEntries(init);
  if (typeof (init as Headers).forEach === 'function' && typeof (init as Headers).get === 'function') {
    const headers: Record<string, string> = {};
    (init as Headers).forEach((value, key) => {
      headers[key] = value;
    });
    return headers;
  }
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(init as Record<string, unknown>)) {
    if (typeof value === 'string') headers[key] = value;
  }
  return headers;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function openDesk(signIn?: (body: unknown) => { status: number; body: unknown }): DeskWindow {
  const calls: FetchCall[] = [];
  const window = new Window({ url: 'http://localhost/' });
  windows.push(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, search } = new URL(requestUrl(input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = headerRecord(init?.headers);
    let body: unknown;
    if (typeof init?.body === 'string' && init.body.length > 0) body = JSON.parse(init.body) as unknown;
    const outcome = method === 'POST' && pathname === '/signin' && signIn
      ? signIn(body)
      : handleRequest(method, `${pathname}${search}`, body, headers);
    calls.push({ method, pathname, search, headers, body, status: outcome.status });
    const payload = typeof outcome.body === 'string' ? outcome.body : JSON.stringify(outcome.body);
    return new window.Response(payload, {
      status: outcome.status,
      headers: { 'content-type': outcome.headers?.['content-type'] ?? 'application/json' },
    });
  };

  const html = deskPage();
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error('desk script missing');
  window.document.write(html.replace(/<script>[\s\S]*?<\/script>/, ''));
  window.eval(script);
  return { window, calls };
}

async function settle(window: Window): Promise<void> {
  await window.happyDOM.waitUntilComplete();
  await window.happyDOM.whenAsyncComplete();
}

function field(window: Window, selector: string): HTMLInputElement {
  const input = window.document.querySelector(selector);
  if (!input) throw new Error(`missing ${selector}`);
  return input as HTMLInputElement;
}

function control(window: Window, selector: string): HTMLElement {
  const element = window.document.querySelector(selector);
  if (!element) throw new Error(`missing ${selector}`);
  return element as HTMLElement;
}

async function submitForm(window: Window, selector: string): Promise<void> {
  const form = control(window, selector) as HTMLFormElement;
  form.requestSubmit();
  await settle(window);
}

function sessionFor(memberId: string, username: string): { status: number; body: unknown } {
  const authorization = authHeaders(memberId).authorization;
  return {
    status: 200,
    body: {
      token: authorization.slice('Bearer '.length),
      account: { id: memberId, username, createdAt: '2026-01-01T00:00:00.000Z' },
    },
  };
}

const windows: Window[] = [];
let accountsDirectory = '';

describe('desk authentication', () => {
  beforeEach(() => {
    accountsDirectory = mkdtempSync(join(tmpdir(), 'library-desk-auth-'));
    resetAccountsForTests(join(accountsDirectory, 'accounts.json'));
    resetSessionsForTests();
    resetRateLimitsForTests();
    resetLoansForTests();
  });

  afterEach(() => {
    for (const window of windows.splice(0)) window.happyDOM.abort();
    rmSync(accountsDirectory, { recursive: true, force: true });
  });

  it('keeps a failed sign-in on the form and explains the failure', async () => {
    handleRequest('POST', '/signup', { username: 'reader1', password: 'secretpass123' });
    const rejected = handleRequest('POST', '/signin', { username: 'reader1', password: 'wrongpassword' });
    expect(rejected.status).toBe(401);
    expect(rejected.body).toEqual({ error: 'invalid_credentials' });

    const { window } = openDesk();
    field(window, '#signin-username').value = 'reader1';
    field(window, '#signin-password').value = 'wrongpassword';
    await submitForm(window, '#signin-form');

    const error = control(window, '#error');
    expect(control(window, '#signin-form').hidden).toBe(false);
    expect(control(window, '#patron-view').hidden).toBe(true);
    expect(control(window, '#signout-btn').hidden).toBe(true);
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('Sign-in failed');
  });

  it('keeps the author beside the title after sign-in and drops checkout actions on sign-out', async () => {
    const { window } = openDesk(() => sessionFor('m-1', 'ada'));
    const row = () => control(window, '#catalog tr[data-book-id="b-1"]');

    expect(row().querySelector('.author')?.textContent).toBe('Homer');
    expect(row().querySelector('button')).toBeNull();
    expect(control(window, '#patron-activity').hidden).toBe(true);

    field(window, '#signin-username').value = 'ada';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');

    expect(row().querySelector('.author')?.textContent).toBe('Homer');
    expect(row().querySelector('button[data-action="checkout"]')).toBeTruthy();
    expect(control(window, '#patron-activity').hidden).toBe(false);
    expect(control(window, '#loans').textContent).not.toContain('Homer');
    expect(control(window, '#queue').textContent).not.toContain('Homer');

    control(window, '#signout-btn').click();
    await settle(window);

    expect(row().querySelector('.author')?.textContent).toBe('Homer');
    expect(row().querySelector('button')).toBeNull();
    expect(control(window, '#patron-activity').hidden).toBe(true);
  });

  it('signs in an existing patron and shows that username', async () => {
    handleRequest('POST', '/signup', { username: 'reader1', password: 'secretpass123' });
    const signedIn = handleRequest('POST', '/signin', { username: 'reader1', password: 'secretpass123' });
    const body = signedIn.body as { token: string; account: { username: string } };
    expect(signedIn.status).toBe(200);
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(body.account.username).toBe('reader1');

    const { window } = openDesk();
    field(window, '#signin-username').value = 'reader1';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');

    const signout = control(window, '#signout-btn') as HTMLButtonElement;
    expect(control(window, '#signin-form').hidden).toBe(true);
    expect(control(window, '#signup-form').hidden).toBe(true);
    expect(control(window, '#patron-view').hidden).toBe(false);
    expect(signout.hidden).toBe(false);
    expect(signout.disabled).toBe(false);
    expect(control(window, '#active-member').textContent).toBe('reader1');
  });

  it('shows the signed-in patron loans, holds, and reservations', async () => {
    handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-2' }, authHeaders('m-2'));
    drainCopies('b-4', 'm-3');
    handleRequest('POST', '/holds', { bookId: 'b-4', memberId: 'm-2' }, authHeaders('m-2'));

    const { window, calls } = openDesk(() => sessionFor('m-2', 'alan'));
    field(window, '#signin-username').value = 'alan';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');

    const bearer = /^Bearer [0-9a-f]{64}$/;
    for (const pathname of ['/members/m-2/loans', '/members/m-2/holds', '/members/m-2/reservations']) {
      const call = calls.find((entry) => entry.method === 'GET' && entry.pathname === pathname);
      expect(call?.headers.Authorization).toMatch(bearer);
    }
    expect(control(window, '#loans').innerHTML).toContain('The Odyssey');
    expect(control(window, '#loans').innerHTML).toContain(`Due ${todayIsoDate(60)}`);
    expect(control(window, '#loans').innerHTML).toContain('60 days remaining');
    expect(control(window, '#loans').innerHTML).toContain('>Return</button>');
    expect(control(window, '#queue').innerHTML).toContain('Frankenstein');
    expect(control(window, '#queue').innerHTML).toContain('waiting');
    expect(control(window, '#loans-empty').hidden).toBe(true);
    expect(control(window, '#queue-empty').hidden).toBe(true);
  });

  it('shows empty notices when the patron has no loans, holds, or reservations', async () => {
    const { window } = openDesk(() => sessionFor('m-3', 'grace'));
    field(window, '#signin-username').value = 'grace';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');

    expect(control(window, '#loans').querySelector('li')).toBeNull();
    expect(control(window, '#queue').querySelector('li')).toBeNull();
    expect(control(window, '#loans-empty').hidden).toBe(false);
    expect(control(window, '#loans-empty').textContent).toBe('No current loans.');
    expect(control(window, '#queue-empty').hidden).toBe(false);
    expect(control(window, '#queue-empty').textContent).toBe('No active waitlist items.');
  });

  it('signs out, revokes the session, and clears patron activity', async () => {
    handleRequest('POST', '/signup', { username: 'reader1', password: 'secretpass123' });
    const { window, calls } = openDesk();
    field(window, '#signin-username').value = 'reader1';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');
    control(window, '#loans').innerHTML = '<li>Private loan</li>';
    control(window, '#queue').innerHTML = '<li>Private hold</li>';

    control(window, '#signout-btn').click();
    await settle(window);

    const signout = calls.find((entry) => entry.method === 'POST' && entry.pathname === '/signout');
    expect(signout?.status).toBe(200);
    expect(signout?.headers.Authorization).toMatch(/^Bearer [0-9a-f]{64}$/);
    expect(control(window, '#loans').innerHTML).toBe('');
    expect(control(window, '#queue').innerHTML).toBe('');
    expect(control(window, '#patron-view').hidden).toBe(true);
    expect(control(window, '#signin-form').hidden).toBe(false);
    expect(control(window, '#signout-btn').hidden).toBe(true);
  });

  it('stays on sign-up when the username is already taken', async () => {
    handleRequest('POST', '/signup', { username: 'reader1', password: 'secretpass123' });
    const conflict = handleRequest('POST', '/signup', { username: 'reader1', password: 'newpassword999' });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toEqual({ error: 'username_already_taken' });

    const { window, calls } = openDesk();
    field(window, '#signup-username').value = 'reader1';
    field(window, '#signup-password').value = 'newpassword999';
    await submitForm(window, '#signup-form');

    const error = control(window, '#error');
    expect(calls.some((entry) => entry.pathname === '/signin')).toBe(false);
    expect(control(window, '#signup-form').hidden).toBe(false);
    expect(control(window, '#patron-view').hidden).toBe(true);
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('already taken');
  });

  it('returns to sign-in when the session expires', async () => {
    const session = sessionFor('m-1', 'ada');
    const token = (session.body as { token: string }).token;
    const { window } = openDesk(() => session);
    field(window, '#signin-username').value = 'ada';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');
    expect(control(window, '#patron-view').hidden).toBe(false);

    revokeSession(token);
    control(window, 'button[data-action="checkout"][data-book-id="b-1"]').click();
    await settle(window);

    const error = control(window, '#error');
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('session has expired');
    expect(control(window, '#signin-form').hidden).toBe(false);
    expect(control(window, '#patron-view').hidden).toBe(true);
    expect(control(window, '#loans').innerHTML).toBe('');
    expect(control(window, '#queue').innerHTML).toBe('');
  });

  it('refuses another patron activity and only loads the signed-in patron', async () => {
    handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-2' }, authHeaders('m-2'));
    handleRequest('POST', '/loans', { bookId: 'b-3', memberId: 'm-1' }, authHeaders('m-1'));
    const ada = authHeaders('m-1');
    expect(handleRequest('GET', '/members/m-2/loans', undefined, ada).status).toBe(403);
    expect(handleRequest('GET', '/members/m-2/holds', undefined, ada).body).toEqual({ error: 'forbidden' });
    expect(handleRequest('GET', '/members/m-2/reservations', undefined, ada).body).toEqual({ error: 'forbidden' });

    const { window, calls } = openDesk(() => sessionFor('m-1', 'ada'));
    field(window, '#signin-username').value = 'ada';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');

    expect(calls.some((entry) => entry.pathname.startsWith('/members/m-2/'))).toBe(false);
    expect(control(window, '#loans').innerHTML).toContain('A Short History of Nearly Everything');
    expect(control(window, '#loans').innerHTML).not.toContain('The Odyssey');
  });

  it('registers, signs in, checks out a book, and signs out', async () => {
    const { window, calls } = openDesk();
    field(window, '#signup-username').value = 'lifecycle_patron';
    field(window, '#signup-password').value = 'lifecycle_pass_123';
    await submitForm(window, '#signup-form');

    expect(calls.find((entry) => entry.method === 'POST' && entry.pathname === '/signup')?.status).toBe(201);
    expect(control(window, '#active-member').textContent).toBe('lifecycle_patron');
    expect(control(window, '#patron-view').hidden).toBe(false);

    control(window, 'button[data-action="checkout"][data-book-id="b-1"]').click();
    await settle(window);

    const checkoutCall = calls.find((entry) => entry.method === 'POST' && entry.pathname === '/loans');
    expect(checkoutCall?.status).toBe(201);
    expect(control(window, '#loans').innerHTML).toContain('The Odyssey');
    expect(control(window, '#loans').innerHTML).toContain(`Due ${todayIsoDate(60)}`);
    expect(control(window, '#loans').innerHTML).toContain('60 days remaining');

    const activity = calls.find((entry) => entry.method === 'GET' && entry.pathname.endsWith('/loans'));
    control(window, '#signout-btn').click();
    await settle(window);

    expect(calls.find((entry) => entry.method === 'POST' && entry.pathname === '/signout')?.status).toBe(200);
    expect(control(window, '#signin-form').hidden).toBe(false);
    expect(control(window, '#patron-view').hidden).toBe(true);
    expect(control(window, '#loans').innerHTML).toBe('');
    expect(handleRequest('GET', activity?.pathname ?? '', undefined, {
      authorization: activity?.headers.Authorization,
    }).status).toBe(401);
  });

  it('indicates overdue status for loans due today or in the past', async () => {
    handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-2' }, authHeaders('m-2'));
    handleRequest('POST', '/loans', { bookId: 'b-3', memberId: 'm-2' }, authHeaders('m-2'));
    const { window } = openDesk(() => sessionFor('m-2', 'alan'));
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await originalFetch(input, init);
      const pathname = new URL(requestUrl(input), 'http://localhost').pathname;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET' && pathname === '/members/m-2/loans') {
        const payload = (await response.json()) as { loans: Array<{ bookId: string; dueAt: string }> };
        const dueByBook: Record<string, string> = { 'b-1': todayIsoDate(0), 'b-3': todayIsoDate(-3) };
        for (const loan of payload.loans) {
          if (dueByBook[loan.bookId]) loan.dueAt = dueByBook[loan.bookId];
        }
        return new window.Response(JSON.stringify(payload), {
          status: response.status,
          headers: { 'content-type': 'application/json' },
        });
      }
      return response;
    };

    field(window, '#signin-username').value = 'alan';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');

    const html = control(window, '#loans').innerHTML;
    expect(html).toContain(`Due ${todayIsoDate(0)}`);
    expect(html).toContain(`Due ${todayIsoDate(-3)}`);
    expect(html.match(/Overdue/g)).toHaveLength(2);
    expect(html).not.toMatch(/\d+ days remaining/);
  });

  it('signs up, checks out a 60-day loan, and returns to the empty loans notice', async () => {
    const { window, calls } = openDesk();
    field(window, '#signup-username').value = 'countdown_patron';
    field(window, '#signup-password').value = 'countdown_pass_123';
    await submitForm(window, '#signup-form');

    control(window, 'button[data-action="checkout"][data-book-id="b-1"]').click();
    await settle(window);

    const checkoutCall = calls.find((entry) => entry.method === 'POST' && entry.pathname === '/loans');
    expect(checkoutCall?.status).toBe(201);
    const loansCall = calls.find((entry) => entry.method === 'GET' && entry.pathname.endsWith('/loans'));
    expect(handleRequest('GET', loansCall?.pathname ?? '', undefined, {
      authorization: loansCall?.headers.Authorization,
    }).body).toMatchObject({
      loans: [expect.objectContaining({ dueAt: todayIsoDate(60), returnedAt: null })],
    });
    expect(control(window, '#loans').innerHTML).toContain('The Odyssey');
    expect(control(window, '#loans').innerHTML).toContain(`Due ${todayIsoDate(60)}`);
    expect(control(window, '#loans').innerHTML).toContain('60 days remaining');

    control(window, 'button[data-action="return"]').click();
    await settle(window);

    const returnCall = calls.find((entry) => entry.method === 'POST' && entry.pathname.includes('/return'));
    expect(returnCall?.status).toBe(200);
    expect(control(window, '#loans').querySelector('li')).toBeNull();
    expect(control(window, '#loans-empty').hidden).toBe(false);
    expect(control(window, '#loans-empty').textContent).toBe('No current loans.');
  });

  it('shows a loan return reminder beside the active loan', async () => {
    const created = handleRequest('POST', '/loans', { bookId: 'b-1', memberId: 'm-2' }, authHeaders('m-2'));
    const loan = loanFrom(created.body);
    loan.dueAt = todayIsoDate(3);
    const notifications = handleRequest('GET', '/members/m-2/notifications', undefined, authHeaders('m-2'));
    const reminder = (notifications.body as { notifications: Array<{ message: string; kind: string }> }).notifications.find(
      (notification) => notification.kind === 'loan_reminder',
    );

    const { window, calls } = openDesk(() => sessionFor('m-2', 'alan'));
    field(window, '#signin-username').value = 'alan';
    field(window, '#signin-password').value = 'secretpass123';
    await submitForm(window, '#signin-form');

    const bearer = /^Bearer [0-9a-f]{64}$/;
    for (const pathname of [
      '/members/m-2/loans',
      '/members/m-2/holds',
      '/members/m-2/reservations',
      '/members/m-2/notifications',
    ]) {
      const call = calls.find((entry) => entry.method === 'GET' && entry.pathname === pathname);
      expect(call?.headers.Authorization).toMatch(bearer);
    }
    const loans = control(window, '#loans');
    expect(loans.textContent).toContain('The Odyssey');
    expect(loans.innerHTML).toContain(`Due ${loan.dueAt}`);
    expect(loans.textContent).toContain('3 days remaining');
    expect(loans.textContent).toContain(reminder?.message);
    expect(loans.innerHTML).toContain('>Return</button>');

    control(window, '#signout-btn').click();
    await settle(window);
    expect(control(window, '#loans').innerHTML).toBe('');
    expect(control(window, '#patron-activity').hidden).toBe(true);
  });
});

const PASSWORD = 'secretpass123';

// Signs up through the API, then gives the stored account the member id, role, or branch a scenario needs.
function register(memberId: string, stored: Partial<MemberAccount> = {}): void {
  expect(handleRequest('POST', '/signup', { username: memberId, password: PASSWORD }).status).toBe(201);
  const file = JSON.parse(readFileSync(getAccountsFilePath(), 'utf8')) as { accounts: MemberAccount[] };
  const account = file.accounts.find((item) => item.username === memberId);
  Object.assign(account ?? {}, { id: memberId, ...stored });
  writeFileSync(getAccountsFilePath(), JSON.stringify(file));
  reloadAccountsFromDisk();
}

function booksAt(target: string): BookView[] {
  const result = handleRequest('GET', target);
  expect(result.status).toBe(200);
  return (result.body as { books: BookView[] }).books;
}

function countsFor(bookId: string): Record<string, string> {
  const book = detailBook(handleRequest('GET', `/books/${bookId}`).body);
  return Object.fromEntries(book.branches.map((entry) => [entry.branch, entry.summary]));
}

function setPreferences(memberId: string, preferences: Record<string, unknown>) {
  return handleRequest('PATCH', `/members/${memberId}/preferences`, preferences, authHeaders(memberId));
}

function post(memberId: string, target: string, body?: unknown) {
  return handleRequest('POST', target, body, authHeaders(memberId));
}

function transferFrom(body: unknown): Transfer {
  return (body as { transfer: Transfer }).transfer;
}

function requestedTransfer(memberId = 'm-1', bookId = 'b-2'): Transfer {
  const requested = post(memberId, '/transfers', { bookId, memberId });
  expect(requested.status).toBe(201);
  return transferFrom(requested.body);
}

function readyTransfer(memberId = 'm-1', bookId = 'b-2'): Transfer {
  const transfer = requestedTransfer(memberId, bookId);
  expect(post('m-staff', `/transfers/${transfer.id}/dispatch`).status).toBe(200);
  expect(post('m-staff', `/transfers/${transfer.id}/receive`).status).toBe(200);
  return transfer;
}

describe('branches and transfers', () => {
  beforeEach(() => {
    accountsDirectory = mkdtempSync(join(tmpdir(), 'library-branches-'));
    resetAccountsForTests(join(accountsDirectory, 'accounts.json'));
    resetSessionsForTests();
    resetRateLimitsForTests();
    resetLoansForTests();
    register('m-1', { homeBranch: 'Central' });
    register('m-2', { homeBranch: 'Central' });
    register('m-staff', { role: 'staff' });
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const window of windows.splice(0)) window.happyDOM.abort();
    rmSync(accountsDirectory, { recursive: true, force: true });
  });

  describe('catalog search', () => {
    it('matches title, author, and dashed or undashed ISBN without a session', () => {
      const idsFor = (query: string) => booksAt(`/books?q=${encodeURIComponent(query)}`).map((book) => book.id);
      expect(idsFor('Odyssey')).toEqual(['b-1']);
      expect(idsFor('Austen')).toEqual(['b-2']);
      expect(idsFor('978-0-14-044913-6')).toEqual(['b-1']);
      expect(idsFor('9780140449136')).toEqual(['b-1']);
    });

    it('reaches the catalog through the HTTP server with its query string', async () => {
      const server = startServer(0);
      try {
        if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}/books?q=Austen&branch=North`);
        const { books } = (await response.json()) as { books: BookView[] };
        expect(books.map((book) => book.id)).toEqual(['b-2']);
        expect(books[0]?.branches.map((entry) => entry.branch)).toEqual(['North']);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });

    it('returns every title for a blank search and says so when nothing matched', () => {
      expect(booksAt('/books')).toHaveLength(4);
      expect(booksAt('/books?q=')).toHaveLength(4);
      expect(booksAt('/books?q=NonexistentTitleQuery99')).toEqual([]);

      const unmatched = handleRequest('GET', '/?q=NonexistentTitleQuery99').body as string;
      expect(unmatched).toMatch(/<tbody id="catalog">\s*<\/tbody>/);
      expect(unmatched).toContain('<p id="catalog-empty" class="empty" role="status">Nothing matched.</p>');
      expect(deskPage()).toContain('<p id="catalog-empty" class="empty" role="status" hidden>Nothing matched.</p>');
      expect(handleRequest('GET', `/?q=${encodeURIComponent('"><script>x</script>')}`).body).toContain(
        'value="&quot;&gt;&lt;script&gt;x&lt;/script&gt;"',
      );
    });

    it('searches from the desk before sign-in', async () => {
      const { window } = openDesk();
      const rows = () => [...window.document.querySelectorAll('#catalog tr')].map((row) => row.getAttribute('data-book-id'));
      const search = async (query: string) => {
        field(window, '#search').value = query;
        await submitForm(window, '#search-form');
      };

      await search('Austen');
      expect(rows()).toEqual(['b-2']);
      expect(control(window, '#catalog').querySelector('button')).toBeNull();
      expect(control(window, '#catalog-empty').hidden).toBe(true);

      await search('NonexistentTitleQuery99');
      expect(rows()).toEqual([]);
      expect(control(window, '#catalog-empty').hidden).toBe(false);
      expect(control(window, '#catalog-empty').textContent).toBe('Nothing matched.');

      field(window, '#search').value = '';
      field(window, '#search').dispatchEvent(new window.Event('input') as unknown as Event);
      await settle(window);
      expect(rows()).toEqual(['b-1', 'b-2', 'b-3', 'b-4']);
      expect(control(window, '#catalog-empty').hidden).toBe(true);
    });

    it('keeps the newest search when an older one answers late', async () => {
      const { window } = openDesk();
      const send = window.fetch.bind(window);
      let answerFirst = () => {};
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await send(input, init);
        if (requestUrl(input).includes('Odyssey')) {
          await new Promise<void>((resolve) => {
            answerFirst = resolve;
          });
        }
        return response;
      };

      field(window, '#search').value = 'Odyssey';
      (control(window, '#search-form') as HTMLFormElement).requestSubmit();
      field(window, '#search').value = 'Austen';
      await submitForm(window, '#search-form');
      answerFirst();
      await settle(window);

      expect(control(window, '#catalog').textContent).toContain('Pride and Prejudice');
      expect(control(window, '#catalog').textContent).not.toContain('The Odyssey');
    });
  });

  describe('catalog rows', () => {
    it('show a cover or placeholder, a shelf, and counts for each branch', async () => {
      const [odyssey, pride] = booksAt('/books');
      expect(odyssey).toMatchObject({ shelfLocation: 'Shelf A-12', coverThumbnail: expect.stringMatching(/^https:/) });
      expect(pride).toMatchObject({ shelfLocation: 'Shelf B-04', coverThumbnail: null });
      expect(countsFor('b-1')).toEqual({
        Central: '2 books, 2 free',
        North: '0 books, 0 free',
        West: '0 books, 0 free',
      });

      const { window } = openDesk();
      const expectRows = () => {
        const covered = control(window, '#catalog tr[data-book-id="b-1"]');
        const plain = control(window, '#catalog tr[data-book-id="b-2"]');
        expect(covered.querySelector('img.cover')?.getAttribute('src')).toBe(odyssey?.coverThumbnail);
        expect(covered.querySelector('.cover-placeholder')).toBeNull();
        expect(covered.querySelector('.shelf')?.textContent).toBe('Shelf A-12');
        expect(covered.querySelector('[data-branch="Central"]')?.textContent).toBe('Central2 books, 2 free');
        expect(plain.querySelector('img')).toBeNull();
        expect(plain.querySelector('.cover-placeholder')).toBeTruthy();
        expect(plain.querySelector('[data-branch="North"] .counts')?.textContent).toBe('1 books, 1 free');
      };
      expectRows();
      await submitForm(window, '#search-form');
      expectRows();
    });
  });

  describe('home branch', () => {
    it('is saved to the account and survives sign-out, a reload, and signing back in', () => {
      const signIn = () => {
        const { token, account } = handleRequest('POST', '/signin', { username: 'm-1', password: PASSWORD }).body as {
          token: string;
          account: MemberAccountPublic;
        };
        return { account, headers: { authorization: `Bearer ${token}` } };
      };
      const first = signIn();
      const saved = handleRequest('PATCH', '/members/m-1/preferences', { homeBranch: 'North' }, first.headers);
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({ account: { id: 'm-1', homeBranch: 'North', catalogBranchFilter: 'all' } });
      expect(JSON.stringify(saved.body)).not.toContain('passwordHash');

      expect(handleRequest('POST', '/signout', undefined, first.headers).status).toBe(200);
      reloadAccountsFromDisk();
      expect(signIn().account).toMatchObject({ id: 'm-1', homeBranch: 'North' });
    });

    it('limits the catalog to one branch or shows every branch', () => {
      expect(setPreferences('m-1', { homeBranch: 'North', catalogBranchFilter: 'home' }).body).toMatchObject({
        account: { homeBranch: 'North', catalogBranchFilter: 'home' },
      });
      const north = booksAt('/books?branch=North');
      expect(north).toHaveLength(4);
      for (const book of north) expect(book.branches.map((entry) => entry.branch)).toEqual(['North']);
      expect(north[0]).toMatchObject({ id: 'b-1', availableCopies: 0, holdEligible: false });
      expect(north[1]).toMatchObject({ id: 'b-2', availableCopies: 1 });

      expect(setPreferences('m-1', { catalogBranchFilter: 'all' }).body).toMatchObject({
        account: { homeBranch: 'North', catalogBranchFilter: 'all' },
      });
      for (const book of booksAt('/books')) {
        expect(book.branches.map((entry) => entry.branch)).toEqual(['Central', 'North', 'West']);
      }
    });

    it('refuses unusable preferences and never grants a role', () => {
      expect(handleRequest('PATCH', '/members/m-1/preferences', { homeBranch: 'North' }).status).toBe(401);
      expect(
        handleRequest('PATCH', '/members/m-2/preferences', { homeBranch: 'North' }, authHeaders('m-1')),
      ).toEqual({ status: 403, body: { error: 'forbidden' } });
      expect(setPreferences('m-3', { homeBranch: 'North' })).toEqual({
        status: 404,
        body: { error: 'member_not_found' },
      });
      expect(setPreferences('m-1', { homeBranch: 'Atlantis' })).toEqual({
        status: 400,
        body: { error: 'unknown_branch' },
      });
      expect(setPreferences('m-1', { catalogBranchFilter: 'nearby' })).toEqual({
        status: 400,
        body: { error: 'invalid_catalog_branch_filter' },
      });
      expect(handleRequest('GET', '/books?branch=Atlantis').status).toBe(400);

      expect(setPreferences('m-1', { role: 'staff' }).body).toMatchObject({
        account: { role: 'patron', homeBranch: 'Central' },
      });
      expect(
        handleRequest('POST', '/signup', { username: 'climber', password: PASSWORD, role: 'staff' }).body,
      ).toMatchObject({ account: { role: 'patron' } });
    });

    it('is chosen on the desk, narrows the catalog, and is restored at the next sign-in', async () => {
      const { window, calls } = openDesk();
      const signIn = async () => {
        field(window, '#signin-username').value = 'm-1';
        field(window, '#signin-password').value = PASSWORD;
        await submitForm(window, '#signin-form');
      };
      const choose = async (selector: string, value: string) => {
        field(window, selector).value = value;
        control(window, selector).dispatchEvent(new window.Event('change') as unknown as Event);
        await settle(window);
      };
      const shownBranches = () =>
        [...control(window, '#catalog tr[data-book-id="b-1"]').querySelectorAll('.branch')].map((item) => item.textContent);

      await signIn();
      expect(field(window, '#home-branch').value).toBe('Central');
      await choose('#home-branch', 'North');
      await choose('#branch-filter', 'home');
      expect(calls.filter((call) => call.method === 'PATCH')).toMatchObject([
        { pathname: '/members/m-1/preferences', body: { homeBranch: 'North' }, status: 200 },
        { pathname: '/members/m-1/preferences', body: { catalogBranchFilter: 'home' }, status: 200 },
      ]);
      expect(calls.some((call) => call.pathname === '/books' && call.search === '?branch=North')).toBe(true);
      expect(shownBranches()).toEqual(['North']);

      control(window, '#signout-btn').click();
      await settle(window);
      expect(shownBranches()).toEqual(['Central', 'North', 'West']);

      await signIn();
      expect(field(window, '#home-branch').value).toBe('North');
      expect(field(window, '#branch-filter').value).toBe('home');
      expect(shownBranches()).toEqual(['North']);
    });
  });

  describe('transfer requests', () => {
    it('are created when the home branch is out and another branch has a free copy', () => {
      expect(countsFor('b-2')).toMatchObject({ Central: '0 books, 0 free', North: '1 books, 1 free' });
      const requested = post('m-1', '/transfers', { bookId: 'b-2', memberId: 'm-1' });
      expect(requested.status).toBe(201);
      expect(transferFrom(requested.body)).toMatchObject({
        bookId: 'b-2',
        memberId: 'm-1',
        status: 'Requested',
        sourceBranch: 'North',
        destinationBranch: 'Central',
        expiresAt: null,
      });
      expect(countsFor('b-2')).toMatchObject({ North: '1 books, 0 free' });
      expect(handleRequest('GET', '/members/m-1/transfers', undefined, authHeaders('m-1')).body).toMatchObject({
        transfers: [{ bookId: 'b-2', status: 'Requested' }],
      });
    });

    it('are rejected when the home branch has copies or no branch can send one', () => {
      expect(post('m-1', '/transfers', { bookId: 'b-1' })).toEqual({
        status: 409,
        body: { error: 'home_branch_has_copies' },
      });
      checkout({ bookId: 'b-4', memberId: 'm-2' });
      expect(post('m-1', '/transfers', { bookId: 'b-4' })).toEqual({
        status: 409,
        body: { error: 'no_transferable_copies' },
      });
    });

    it('are rejected for a missing session, another member, a bad book, no home branch, or a repeat', () => {
      expect(handleRequest('POST', '/transfers', { bookId: 'b-2' }).status).toBe(401);
      expect(post('m-1', '/transfers', { bookId: 'b-2', memberId: 'm-2' }).status).toBe(403);
      expect(post('m-1', '/transfers', {}).body).toEqual({ error: 'missing_book_or_member' });
      expect(post('m-1', '/transfers', { bookId: 'b-99' })).toEqual({ status: 404, body: { error: 'unknown_book' } });
      expect(post('m-3', '/transfers', { bookId: 'b-2' })).toEqual({
        status: 409,
        body: { error: 'home_branch_not_set' },
      });
      requestedTransfer('m-1', 'b-3');
      expect(post('m-1', '/transfers', { bookId: 'b-3' })).toEqual({
        status: 409,
        body: { error: 'duplicate_transfer' },
      });
      expect(handleRequest('GET', '/members/m-1/transfers', undefined, authHeaders('m-2')).status).toBe(403);
    });

    it('take the copy from the branch with the most free copies', () => {
      expect(countsFor('b-3')).toMatchObject({ North: '1 books, 1 free', West: '2 books, 2 free' });
      expect(requestedTransfer('m-1', 'b-3').sourceBranch).toBe('West');
    });
  });

  describe('transfer lifecycle', () => {
    it('moves from Requested to In transit to Ready at the home branch', () => {
      const { id } = requestedTransfer();
      expect(post('m-staff', `/transfers/${id}/receive`)).toEqual({
        status: 409,
        body: { error: 'invalid_transfer_state' },
      });

      const dispatched = post('m-staff', `/transfers/${id}/dispatch`);
      expect(dispatched.status).toBe(200);
      expect(transferFrom(dispatched.body)).toMatchObject({ status: 'In transit', dispatchedAt: expect.any(String) });

      const received = post('m-staff', `/transfers/${id}/receive`);
      expect(received.status).toBe(200);
      expect(transferFrom(received.body)).toMatchObject({
        status: 'Ready at Central',
        readyAt: expect.any(String),
        expiresAt: todayIsoDate(7),
      });

      expect(post('m-staff', `/transfers/${id}/dispatch`).status).toBe(409);
      expect(post('m-staff', '/transfers/trans-99/dispatch')).toEqual({
        status: 404,
        body: { error: 'transfer_not_found' },
      });
      expect(handleRequest('POST', `/transfers/${id}/receive`).status).toBe(401);
    });

    it('returns an uncollected copy to its source branch after the 7-day window', () => {
      const transfer = readyTransfer();
      expect(processTransferExpirations(todayIsoDate(7))).toEqual([]);
      expect(transfer.status).toBe('Ready at Central');
      expect(countsFor('b-2')).toMatchObject({ North: '1 books, 0 free' });

      expect(processTransferExpirations(todayIsoDate(8))).toEqual([transfer]);
      expect(transfer.status).toBe('returned/expired');
      expect(countsFor('b-2')).toMatchObject({ North: '1 books, 1 free' });
    });

    it('expires a lapsed pickup when the catalog, the transfers, or a checkout reads it', () => {
      for (const read of [
        () => expect(countsFor('b-2')).toMatchObject({ North: '1 books, 1 free' }),
        () => handleRequest('GET', '/members/m-1/transfers', undefined, authHeaders('m-1')),
        () => expect(post('m-2', '/loans', { bookId: 'b-2' }).status).toBe(201),
      ]) {
        resetLoansForTests();
        const transfer = readyTransfer();
        vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${todayIsoDate(8)}T12:00:00.000Z`) });
        read();
        expect(transfer.status).toBe('returned/expired');
        vi.useRealTimers();
      }
    });
  });

  describe('transferred copies', () => {
    it('cannot be checked out by anyone but the member they are for', () => {
      const { id } = requestedTransfer();
      const refused = { status: 409, body: { error: 'copy_held_for_other_member' } };
      const early = { status: 409, body: { error: 'transfer_not_ready' } };
      expect(post('m-2', '/loans', { bookId: 'b-2' })).toEqual(refused);
      post('m-staff', `/transfers/${id}/dispatch`);
      expect(post('m-2', '/loans', { bookId: 'b-2' })).toEqual(refused);
      expect(post('m-1', '/loans', { bookId: 'b-2' })).toEqual(early);
      post('m-staff', `/transfers/${id}/receive`);
      expect(post('m-2', '/loans', { bookId: 'b-2' })).toEqual(refused);

      const pickup = post('m-1', '/loans', { bookId: 'b-2', memberId: 'm-1' });
      expect(pickup.status).toBe(201);
      expect(handleRequest('GET', '/members/m-1/transfers', undefined, authHeaders('m-1')).body).toMatchObject({
        transfers: [{ id, status: 'fulfilled', fulfilledAt: expect.any(String) }],
      });

      post('m-1', `/loans/${loanFrom(pickup.body).id}/return`);
      expect(countsFor('b-2')).toEqual({
        Central: '0 books, 0 free',
        North: '1 books, 1 free',
        West: '0 books, 0 free',
      });
    });

    it('are never copies already set aside for a waiting hold', () => {
      const loan = checkout({ bookId: 'b-2', memberId: 'm-2' });
      expect(post('m-3', '/holds', { bookId: 'b-2' }).status).toBe(201);
      post('m-2', `/loans/${loan.id}/return`);
      expect(countsFor('b-2')).toMatchObject({ North: '1 books, 0 free' });

      expect(post('m-1', '/transfers', { bookId: 'b-2' }).body).toEqual({ error: 'no_transferable_copies' });
      const pickup = post('m-3', '/loans', { bookId: 'b-2' });
      expect(pickup.status).toBe(201);
      expect(loanFrom(pickup.body).branch).toBe('North');
    });

    it('go to the next waiting member when a transfer is cancelled or lapses', () => {
      const holdFor = () => handleRequest('GET', '/members/m-3/holds', undefined, authHeaders('m-3')).body;

      const cancelled = requestedTransfer();
      expect(post('m-3', '/holds', { bookId: 'b-2' }).status).toBe(201);
      post('m-staff', `/transfers/${cancelled.id}/cancel`);
      expect(holdFor()).toMatchObject({ holds: [{ status: 'notified', branch: 'North' }] });
      expect(availableCopies('b-2')).toBe(0);

      resetLoansForTests();
      readyTransfer();
      expect(post('m-3', '/holds', { bookId: 'b-2' }).status).toBe(201);
      processTransferExpirations(todayIsoDate(8));
      expect(holdFor()).toMatchObject({ holds: [{ status: 'notified', branch: 'North', expiresAt: todayIsoDate(15) }] });
    });

    it('leave other copies free, and loans come from the home branch when it has one', () => {
      requestedTransfer('m-1', 'b-3');
      setPreferences('m-2', { homeBranch: 'North' });
      const loan = post('m-2', '/loans', { bookId: 'b-3' });
      expect(loan.status).toBe(201);
      expect(loanFrom(loan.body).branch).toBe('North');
      expect(countsFor('b-3')).toMatchObject({ North: '1 books, 0 free', West: '2 books, 1 free' });
    });
  });

  describe('transfer cancellation', () => {
    it('lets staff cancel a requested transfer and frees the source copy', () => {
      const { id } = requestedTransfer();
      expect(countsFor('b-2')).toMatchObject({ North: '1 books, 0 free' });
      const cancelled = post('m-staff', `/transfers/${id}/cancel`, {});
      expect(cancelled.status).toBe(200);
      expect(transferFrom(cancelled.body)).toMatchObject({ status: 'cancelled', cancelledAt: expect.any(String) });
      expect(countsFor('b-2')).toMatchObject({ North: '1 books, 1 free' });
    });

    it('is refused once the copy has left the source branch', () => {
      const { id } = requestedTransfer();
      const refused = { status: 409, body: { error: 'transfer_already_in_transit' } };
      post('m-staff', `/transfers/${id}/dispatch`);
      expect(post('m-staff', `/transfers/${id}/cancel`)).toEqual(refused);
      post('m-staff', `/transfers/${id}/receive`);
      expect(post('m-staff', `/transfers/${id}/cancel`)).toEqual(refused);
    });

    it('is refused without a session or a staff role', () => {
      const transfer = requestedTransfer();
      expect(handleRequest('POST', `/transfers/${transfer.id}/cancel`)).toEqual({
        status: 401,
        body: { error: 'unauthorized' },
      });
      expect(post('m-1', `/transfers/${transfer.id}/cancel`)).toEqual({ status: 403, body: { error: 'forbidden' } });
      expect(transfer.status).toBe('Requested');
    });
  });

  it('walks a patron from search to transfer to a 60-day loan', () => {
    expect(setPreferences('m-1', { homeBranch: 'Central' }).status).toBe(200);
    const [found] = booksAt(`/books?q=${encodeURIComponent('Pride and Prejudice')}`);
    expect(found?.branches).toMatchObject([
      { branch: 'Central', freeCopies: 0 },
      { branch: 'North', freeCopies: 1 },
      { branch: 'West', freeCopies: 0 },
    ]);

    const transfer = requestedTransfer();
    expect(transfer.status).toBe('Requested');
    post('m-staff', `/transfers/${transfer.id}/dispatch`);
    post('m-staff', `/transfers/${transfer.id}/receive`);
    expect(transfer.status).toBe('Ready at Central');
    expect(post('m-2', '/loans', { bookId: 'b-2' }).status).toBe(409);

    const loan = post('m-1', '/loans', { bookId: 'b-2' });
    expect(loan.status).toBe(201);
    expect(loanFrom(loan.body)).toMatchObject({ memberId: 'm-1', dueAt: todayIsoDate(60) });
    expect(transfer.status).toBe('fulfilled');
  });

  it('requests a transfer on the desk, follows its state, and picks it up', async () => {
    const { window } = openDesk();
    const row = (bookId: string) => control(window, `#catalog tr[data-book-id="${bookId}"]`);
    const transferList = () => control(window, '#transfers').textContent;
    const signIn = async () => {
      field(window, '#signin-username').value = 'm-1';
      field(window, '#signin-password').value = PASSWORD;
      await submitForm(window, '#signin-form');
    };
    const signInAgain = async () => {
      control(window, '#signout-btn').click();
      await settle(window);
      expect(transferList()).toBe('');
      await signIn();
    };

    await signIn();
    expect(row('b-1').querySelector('[data-action="transfer"]')).toBeNull();
    expect(control(window, '#transfers-empty').hidden).toBe(false);

    control(window, '#catalog button[data-action="transfer"][data-book-id="b-2"]').click();
    await settle(window);
    expect(transferList()).toContain('Pride and Prejudice');
    expect(control(window, '#transfers .status').textContent).toBe('Requested');
    expect(row('b-2').querySelector('.actions')?.textContent).toBe('Requested');
    expect(row('b-2').querySelector('.actions button')).toBeNull();

    post('m-staff', '/transfers/trans-1/dispatch');
    await signInAgain();
    expect(control(window, '#transfers .status').textContent).toBe('In transit');

    post('m-staff', '/transfers/trans-1/receive');
    await signInAgain();
    expect(control(window, '#transfers .status').textContent).toBe('Ready at Central');
    expect(transferList()).toContain(`Pick up by ${todayIsoDate(7)}`);

    control(window, '#transfers button[data-action="pickup"]').click();
    await settle(window);
    expect(control(window, '#loans').textContent).toContain('Pride and Prejudice');
    expect(control(window, '#transfers').querySelector('li')).toBeNull();
    expect(control(window, '#error').hidden).toBe(true);
  });
});

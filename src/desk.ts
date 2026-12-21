import { branchSummary, listBooks, listBranches } from './catalog.js';
import { availableCopies } from './loans.js';
import type { Book } from './types.js';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function availabilityLabel(available: number): string {
  return available === 1 ? '1 copy available' : `${available} copies available`;
}

function coverHtml(coverThumbnail: Book['coverThumbnail']): string {
  return coverThumbnail
    ? `<img class="cover" src="${escapeHtml(coverThumbnail)}" alt="">`
    : '<span class="cover cover-placeholder" aria-hidden="true"></span>';
}

function branchesHtml(branches: Book['branches']): string {
  const items = branches.map((entry) => {
    const branch = escapeHtml(entry.branch);
    return `<li data-branch="${branch}"><span class="branch">${branch}</span><span class="counts">${branchSummary(entry)}</span></li>`;
  });
  return `<ul class="branches">${items.join('')}</ul>`;
}

const clientScript = `
var signinForm = document.querySelector('#signin-form');
var signupForm = document.querySelector('#signup-form');
var signinUsername = document.querySelector('#signin-username');
var signinPassword = document.querySelector('#signin-password');
var signupUsername = document.querySelector('#signup-username');
var signupPassword = document.querySelector('#signup-password');
var patronView = document.querySelector('#patron-view');
var patronActivity = document.querySelector('#patron-activity');
var activeMemberEl = document.querySelector('#active-member');
var signoutBtn = document.querySelector('#signout-btn');
var searchForm = document.querySelector('#search-form');
var searchInput = document.querySelector('#search');
var homeBranchSelect = document.querySelector('#home-branch');
var branchFilterSelect = document.querySelector('#branch-filter');
var catalog = document.querySelector('#catalog');
var catalogEmpty = document.querySelector('#catalog-empty');
var loansEl = document.querySelector('#loans');
var loansEmpty = document.querySelector('#loans-empty');
var transfersEl = document.querySelector('#transfers');
var transfersEmpty = document.querySelector('#transfers-empty');
var queueEl = document.querySelector('#queue');
var queueEmpty = document.querySelector('#queue-empty');
var errorEl = document.querySelector('#error');
var sessionToken = null;
var activeMember = null;
var refreshToken = 0;
var catalogToken = 0;
var searchTimer = null;
var visibleBooks = null;
var activeTransfers = [];
var busy = false;

var messages = {
  hold_limit_exceeded: 'You can have at most 3 active holds.',
  duplicate_hold: 'You already have a hold on this title.',
  duplicate_reservation: 'You already have a reservation on this title.',
  copies_available: 'A copy is still available. Check it out instead.',
  no_copies_available: 'That copy is no longer available.',
  queue_priority_conflict: 'That copy is reserved for another member.',
  copy_held_for_other_member: 'That copy is reserved for another member.',
  home_branch_has_copies: 'Your home branch has a free copy. Check it out instead.',
  no_transferable_copies: 'No other branch has a free copy. Place a hold or a reservation instead.',
  home_branch_not_set: 'Choose your home branch before you request a transfer.',
  duplicate_transfer: 'You already have a transfer for this title.',
  transfer_not_ready: 'Your copy has not arrived yet.',
  unauthorized: 'Your session has expired. Sign in again.'
};

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function availabilityLabel(available) {
  return available === 1 ? '1 copy available' : available + ' copies available';
}

function showError(code) {
  errorEl.hidden = false;
  errorEl.textContent = messages[code] || code;
}

function clearError() {
  errorEl.hidden = true;
  errorEl.textContent = '';
}

function bookTitle(books, bookId) {
  var match = books.find(function (book) { return book.id === bookId; });
  return match ? match.title : bookId;
}

function signInFailureMessage(status, code) {
  if (status === 429 || code === 'rate_limited') {
    return 'Sign-in failed because too many attempts were made. Try again later.';
  }
  return 'Sign-in failed. Check your username and password and try again.';
}

function signUpFailureMessage(status, code) {
  if (status === 409 || code === 'username_already_taken') {
    return 'That username is already taken. Choose a different username.';
  }
  return 'Sign-up failed. Check the form and try again.';
}

function homeOnlyBranch() {
  return activeMember && activeMember.catalogBranchFilter === 'home' ? activeMember.homeBranch : undefined;
}

function showSignedOut() {
  var wasHomeOnly = Boolean(homeOnlyBranch());
  refreshToken += 1;
  sessionToken = null;
  activeMember = null;
  activeTransfers = [];
  loansEl.innerHTML = '';
  transfersEl.innerHTML = '';
  queueEl.innerHTML = '';
  loansEmpty.hidden = true;
  transfersEmpty.hidden = true;
  queueEmpty.hidden = true;
  activeMemberEl.textContent = '';
  signinForm.hidden = false;
  signupForm.hidden = false;
  patronView.hidden = true;
  patronActivity.hidden = true;
  signoutBtn.hidden = true;
  renderCatalog();
  // The next visitor should see every branch, not the last patron's.
  if (wasHomeOnly) loadCatalog().catch(function () {});
}

function showPreferences() {
  homeBranchSelect.value = activeMember.homeBranch || '';
  branchFilterSelect.value = homeOnlyBranch() ? 'home' : 'all';
  branchFilterSelect.disabled = !activeMember.homeBranch;
}

function showSignedIn(account) {
  activeMember = account;
  activeMemberEl.textContent = account.username || account.name || account.id;
  signinForm.hidden = true;
  signupForm.hidden = true;
  patronView.hidden = false;
  patronActivity.hidden = false;
  signoutBtn.hidden = false;
  showPreferences();
}

function jsonHeaders() {
  var headers = { 'content-type': 'application/json' };
  if (sessionToken) headers.Authorization = 'Bearer ' + sessionToken;
  return headers;
}

async function readJson(response) {
  return response.json().catch(function () { return {}; });
}

async function sendJson(method, url, payload) {
  var response = await fetch(url, {
    method: method,
    headers: jsonHeaders(),
    body: JSON.stringify(payload)
  });
  var body = await readJson(response);
  if (!response.ok) {
    var error = new Error(body.error || 'request_failed');
    error.code = body.error || 'request_failed';
    error.status = response.status;
    throw error;
  }
  return body;
}

function coverHtml(book) {
  return book.coverThumbnail
    ? '<img class="cover" src="' + escapeHtml(book.coverThumbnail) + '" alt="">'
    : '<span class="cover cover-placeholder" aria-hidden="true"></span>';
}

function branchesHtml(branches) {
  return '<ul class="branches">' + branches.map(function (entry) {
    var branch = escapeHtml(entry.branch);
    return '<li data-branch="' + branch + '"><span class="branch">' + branch + '</span><span class="counts">' + escapeHtml(entry.summary) + '</span></li>';
  }).join('') + '</ul>';
}

function isReadyTransfer(transfer) {
  return transfer.status === 'Ready at ' + transfer.destinationBranch;
}

function isActiveTransfer(transfer) {
  return transfer.status === 'Requested' || transfer.status === 'In transit' || isReadyTransfer(transfer);
}

function homeBranchIsOut(book) {
  return book.branches.some(function (entry) {
    return entry.branch === activeMember.homeBranch && entry.freeCopies === 0;
  });
}

function catalogActions(book) {
  var actions = '';
  if (book.availableCopies > 0) {
    actions += '<button type="button" data-action="checkout" data-book-id="' + book.id + '">Check out</button>';
  }
  var transfer = activeTransfers.find(function (item) { return item.bookId === book.id; });
  if (transfer) {
    actions += '<span class="transfer-state">' + escapeHtml(transfer.status) + '</span>';
  } else if (book.holdEligible) {
    actions += '<button type="button" data-action="hold" data-book-id="' + book.id + '">Hold</button><button type="button" data-action="reserve" data-book-id="' + book.id + '">Reserve</button>';
  } else if (homeBranchIsOut(book)) {
    actions += '<button type="button" data-action="transfer" data-book-id="' + book.id + '">Request transfer</button>';
  }
  return actions;
}

// Until the first fetch, the rows on the page are the ones the server rendered.
function renderCatalog() {
  if (!visibleBooks) return;
  catalogEmpty.hidden = visibleBooks.length > 0;
  catalog.innerHTML = visibleBooks.map(function (book) {
    var available = book.availableCopies;
    var actions = activeMember ? catalogActions(book) : '';
    return '<tr data-book-id="' + book.id + '"><td>' + coverHtml(book) + '</td><td>' + escapeHtml(book.title) + '</td><td class="author">' + escapeHtml(book.author) + '</td><td class="available" data-available="' + available + '">' + availabilityLabel(available) + '</td><td class="shelf">' + escapeHtml(book.shelfLocation) + '</td><td>' + branchesHtml(book.branches) + '</td><td class="actions">' + actions + '</td></tr>';
  }).join('');
}

function catalogUrl() {
  var params = new URLSearchParams();
  var query = searchInput.value.trim();
  var branch = homeOnlyBranch();
  if (query) params.set('q', query);
  if (branch) params.set('branch', branch);
  var search = params.toString();
  return search ? '/books?' + search : '/books';
}

// A slow answer to an earlier search must not replace the rows of a later one.
async function loadCatalog() {
  var version = ++catalogToken;
  try {
    var response = await fetch(catalogUrl());
    var body = await readJson(response);
    if (version !== catalogToken) return;
    if (!response.ok) throw new Error(body.error || 'request_failed');
    visibleBooks = body.books || [];
    renderCatalog();
  } catch (error) {
    if (version === catalogToken) throw error;
  }
}

function daysRemainingUntil(dueAt) {
  var today = new Date().toISOString().slice(0, 10);
  var dueMs = Date.parse(dueAt + 'T00:00:00.000Z');
  var todayMs = Date.parse(today + 'T00:00:00.000Z');
  return Math.round((dueMs - todayMs) / 86400000);
}

function renderLoans(loans, books, notifications) {
  var active = loans.filter(function (loan) { return loan.returnedAt === null; });
  loansEmpty.hidden = active.length > 0;
  loansEl.innerHTML = active.map(function (loan) {
    var daysRemaining = daysRemainingUntil(loan.dueAt);
    var status = daysRemaining > 0
      ? '<span class="remaining">' + daysRemaining + ' days remaining</span>'
      : '<span class="overdue">Overdue</span>';
    var reminders = (notifications || []).filter(function (notification) {
      return notification.kind === 'loan_reminder' && notification.loanId === loan.id;
    }).map(function (notification) {
      return '<p class="return-reminder">' + escapeHtml(notification.message) + '</p>';
    }).join('');
    return '<li data-loan-id="' + loan.id + '"><span class="loan-title">' + escapeHtml(bookTitle(books, loan.bookId)) + '</span><span class="due">Due ' + loan.dueAt + '</span>' + status + reminders + '<button type="button" data-action="return" data-loan-id="' + loan.id + '">Return</button></li>';
  }).join('');
}

function renderTransfers(books) {
  transfersEmpty.hidden = activeTransfers.length > 0;
  transfersEl.innerHTML = activeTransfers.map(function (transfer) {
    var ready = isReadyTransfer(transfer);
    var detail = ready
      ? 'Pick up by ' + transfer.expiresAt
      : 'From ' + transfer.sourceBranch + ' to ' + transfer.destinationBranch;
    var pickup = ready
      ? '<button type="button" data-action="pickup" data-book-id="' + transfer.bookId + '">Pick up</button>'
      : '';
    return '<li data-kind="transfer" data-book-id="' + transfer.bookId + '"><span class="queue-title">' + escapeHtml(bookTitle(books, transfer.bookId)) + '</span><span class="status">' + escapeHtml(transfer.status) + '</span><span class="due">' + escapeHtml(detail) + '</span>' + pickup + '</li>';
  }).join('');
}

function renderQueue(holds, reservations, books) {
  var items = [];
  holds.forEach(function (hold) {
    if (hold.status !== 'waiting' && hold.status !== 'notified' && hold.status !== 'expired') return;
    var detail = hold.status;
    if (hold.status === 'notified' && hold.expiresAt) {
      detail = 'notified, ready for pickup. Pickup by ' + hold.expiresAt;
    }
    var pickup = hold.status === 'notified'
      ? '<button type="button" data-action="pickup" data-book-id="' + hold.bookId + '">Pick up</button>'
      : '';
    items.push('<li data-kind="hold" data-status="' + hold.status + '" data-book-id="' + hold.bookId + '"><span class="queue-title">' + escapeHtml(bookTitle(books, hold.bookId)) + '</span><span class="status">' + detail + '</span>' + pickup + '</li>');
  });
  reservations.forEach(function (reservation) {
    if (reservation.status !== 'pending' && reservation.status !== 'held') return;
    var detail = reservation.status === 'held' ? 'held, ready for pickup' : reservation.status;
    var pickup = reservation.status === 'held'
      ? '<button type="button" data-action="pickup" data-book-id="' + reservation.bookId + '">Pick up</button>'
      : '';
    items.push('<li data-kind="reservation" data-status="' + reservation.status + '" data-book-id="' + reservation.bookId + '"><span class="queue-title">' + escapeHtml(bookTitle(books, reservation.bookId)) + '</span><span class="status">' + detail + '</span>' + pickup + '</li>');
  });
  queueEmpty.hidden = items.length > 0;
  queueEl.innerHTML = items.join('');
}

async function refresh() {
  if (!sessionToken || !activeMember) return;
  var token = ++refreshToken;
  var catalogVersion = ++catalogToken;
  var memberId = activeMember.id;
  var authToken = sessionToken;
  loansEl.innerHTML = '';
  transfersEl.innerHTML = '';
  queueEl.innerHTML = '';
  loansEmpty.hidden = true;
  transfersEmpty.hidden = true;
  queueEmpty.hidden = true;
  try {
    var activityHeaders = { Authorization: 'Bearer ' + authToken };
    var viewUrl = catalogUrl();
    var requests = [
      fetch('/books'),
      fetch('/members/' + memberId + '/loans', { headers: activityHeaders }),
      fetch('/members/' + memberId + '/holds', { headers: activityHeaders }),
      fetch('/members/' + memberId + '/reservations', { headers: activityHeaders }),
      fetch('/members/' + memberId + '/notifications', { headers: activityHeaders }),
      fetch('/members/' + memberId + '/transfers', { headers: activityHeaders })
    ];
    // Loans and queues name titles a narrowed catalog may leave out, so the full list is always fetched too.
    if (viewUrl !== '/books') requests.push(fetch(viewUrl));
    var responses = await Promise.all(requests);
    if (token !== refreshToken) return;
    var unauthorized = responses.slice(1).some(function (response) { return response.status === 401; });
    if (unauthorized) {
      showSignedOut();
      showError('Your session has expired. Sign in again.');
      return;
    }
    var failed = responses.slice(1).find(function (response) { return !response.ok; });
    if (failed) {
      var failure = await readJson(failed);
      if (token !== refreshToken) return;
      showError(failure.error || 'request_failed');
      return;
    }
    var books = await readJson(responses[0]);
    var loans = await readJson(responses[1]);
    var holds = await readJson(responses[2]);
    var reservations = await readJson(responses[3]);
    var notifications = await readJson(responses[4]);
    var transfers = await readJson(responses[5]);
    var view = responses[6] ? await readJson(responses[6]) : books;
    if (token !== refreshToken) return;
    activeTransfers = (transfers.transfers || []).filter(isActiveTransfer);
    if (catalogVersion === catalogToken) visibleBooks = view.books || [];
    renderCatalog();
    renderLoans(loans.loans || [], books.books || [], notifications.notifications || []);
    renderTransfers(books.books || []);
    renderQueue(holds.holds || [], reservations.reservations || [], books.books || []);
  } catch (error) {
    if (token !== refreshToken) return;
    showError('Sign-in failed. Check your username and password and try again.');
  }
}

async function enterSession(token, account) {
  sessionToken = token;
  showSignedIn(account);
  clearError();
  await refresh();
}

signinForm.addEventListener('submit', async function (event) {
  event.preventDefault();
  if (busy) return;
  busy = true;
  clearError();
  try {
    var response = await fetch('/signin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: signinUsername.value,
        password: signinPassword.value
      })
    });
    var body = await readJson(response);
    if (!response.ok) {
      showError(signInFailureMessage(response.status, body.error));
      showSignedOut();
      return;
    }
    await enterSession(body.token, body.account);
  } catch (error) {
    showError('Sign-in failed. Check your username and password and try again.');
    showSignedOut();
  } finally {
    busy = false;
  }
});

signupForm.addEventListener('submit', async function (event) {
  event.preventDefault();
  if (busy) return;
  busy = true;
  clearError();
  try {
    var username = signupUsername.value;
    var password = signupPassword.value;
    var response = await fetch('/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: username, password: password })
    });
    var body = await readJson(response);
    if (!response.ok) {
      showError(signUpFailureMessage(response.status, body.error));
      showSignedOut();
      return;
    }
    await enterSessionFromCredentials(username, password);
  } catch (error) {
    showError('Sign-up failed. Check the form and try again.');
    showSignedOut();
  } finally {
    busy = false;
  }
});

async function enterSessionFromCredentials(username, password) {
  var response = await fetch('/signin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: username, password: password })
  });
  var body = await readJson(response);
  if (!response.ok) {
    showError(signInFailureMessage(response.status, body.error));
    showSignedOut();
    return;
  }
  await enterSession(body.token, body.account);
}

signoutBtn.addEventListener('click', async function () {
  if (busy) return;
  busy = true;
  clearError();
  var token = sessionToken;
  try {
    if (token) {
      await fetch('/signout', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token }
      });
    }
  } finally {
    showSignedOut();
    busy = false;
  }
});

async function runAction(work) {
  if (busy || !activeMember || !sessionToken) return;
  busy = true;
  clearError();
  try {
    await work(activeMember.id);
    await refresh();
  } catch (error) {
    if (error.status === 401 || error.code === 'unauthorized') {
      showSignedOut();
      showError('Your session has expired. Sign in again.');
      return;
    }
    showError(error.code || 'request_failed');
    await refresh();
  } finally {
    busy = false;
  }
}

document.body.addEventListener('click', function (event) {
  var button = event.target.closest('button[data-action]');
  if (!button) return;
  var action = button.dataset.action;
  var bookId = button.dataset.bookId;
  runAction(async function (memberId) {
    if (action === 'checkout' || action === 'pickup') {
      await sendJson('POST', '/loans', { bookId: bookId, memberId: memberId });
    } else if (action === 'return') {
      await sendJson('POST', '/loans/' + button.dataset.loanId + '/return', {});
    } else if (action === 'hold') {
      await sendJson('POST', '/holds', { bookId: bookId, memberId: memberId });
    } else if (action === 'reserve') {
      await sendJson('POST', '/reservations', { bookId: bookId, memberId: memberId });
    } else if (action === 'transfer') {
      await sendJson('POST', '/transfers', { bookId: bookId, memberId: memberId });
    }
  });
});

async function savePreference(preference) {
  await runAction(async function (memberId) {
    var body = await sendJson('PATCH', '/members/' + memberId + '/preferences', preference);
    activeMember = body.account;
  });
  // Shows what is saved, which undoes the choice if saving it failed.
  if (activeMember) showPreferences();
}

homeBranchSelect.addEventListener('change', function () {
  savePreference({ homeBranch: homeBranchSelect.value });
});

branchFilterSelect.addEventListener('change', function () {
  savePreference({ catalogBranchFilter: branchFilterSelect.value });
});

async function search() {
  clearTimeout(searchTimer);
  clearError();
  try {
    await loadCatalog();
  } catch (error) {
    showError('Search failed. Try again.');
  }
}

searchInput.addEventListener('input', function () {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(search, 200);
});

searchForm.addEventListener('submit', function (event) {
  event.preventDefault();
  search();
});
`;

export function renderDeskHtml(query = ''): string {
  const books = listBooks(query);
  const catalogRows = books
    .map((book) => {
      const available = availableCopies(book.id);
      return `<tr data-book-id="${escapeHtml(book.id)}"><td>${coverHtml(book.coverThumbnail)}</td><td>${escapeHtml(book.title)}</td><td class="author">${escapeHtml(book.author)}</td><td class="available" data-available="${available}">${availabilityLabel(available)}</td><td class="shelf">${escapeHtml(book.shelfLocation)}</td><td>${branchesHtml(book.branches)}</td><td class="actions"></td></tr>`;
    })
    .join('');
  const branchOptions = listBranches()
    .map((branch) => `<option value="${escapeHtml(branch)}">${escapeHtml(branch)}</option>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Library desk</title>
  <style>
    :root {
      color-scheme: light;
      --ink: #1d1914;
      --muted: #5e564c;
      --paper: #f6f1e8;
      --card: #fffaf3;
      --line: #e2d8c8;
      --stamp: #8d3428;
      --stamp-ink: #fff8f4;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--paper);
      color: var(--ink);
      font: 16px/1.45 "Iowan Old Style", Palatino, "Palatino Linotype", serif;
    }
    main {
      width: min(920px, calc(100% - 32px));
      margin: 0 auto;
      padding: 32px 0 48px;
    }
    header { margin-bottom: 28px; }
    h1 {
      margin: 0 0 4px;
      font-size: 40px;
      font-weight: 600;
      letter-spacing: -0.03em;
    }
    h2 {
      margin: 0 0 12px;
      font-size: 22px;
    }
    p { margin: 0; }
    .lede { color: var(--muted); }
    label { display: block; margin-bottom: 6px; color: var(--muted); }
    input, button, select { font: inherit; color: inherit; }
    input {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid var(--line);
      background: var(--card);
      margin-bottom: 12px;
    }
    select { padding: 7px 10px; border: 1px solid var(--line); background: var(--card); }
    .auth-forms {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      margin-bottom: 16px;
    }
    form, section, .patron-bar {
      background: var(--card);
      border: 1px solid var(--line);
    }
    form, section { padding: 18px 18px 8px; }
    section { margin-bottom: 16px; }
    .patron-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      padding: 16px 18px;
      margin-bottom: 16px;
    }
    .patron-bar button { margin: 0; }
    .branch-preferences { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
    .branch-preferences label { margin: 0; }
    #search-form { padding: 0; border: 0; }
    .search-row { display: flex; align-items: flex-start; gap: 8px; }
    .search-row button { margin: 0; padding: 9px 14px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 10px 8px; border-top: 1px solid var(--line); vertical-align: middle; }
    th { color: var(--muted); font-weight: 500; border-top: 0; }
    .due, .status, .shelf, .counts { white-space: nowrap; }
    .cover { display: block; width: 40px; height: 60px; object-fit: cover; background: var(--line); }
    .branches { margin: 0; }
    .branches li { padding: 0; border: 0; }
    .branch { color: var(--muted); }
    .transfer-state { color: var(--muted); }
    .author { white-space: normal; }
    button {
      margin: 0 8px 8px 0;
      padding: 7px 12px;
      border: 0;
      background: var(--stamp);
      color: var(--stamp-ink);
      white-space: nowrap;
      cursor: pointer;
    }
    button:hover { filter: brightness(1.08); }
    ul { list-style: none; padding: 0; margin: 0 0 12px; }
    li {
      display: flex;
      gap: 12px;
      align-items: center;
      justify-content: space-between;
      padding: 10px 0;
      border-top: 1px solid var(--line);
    }
    .loan-title, .queue-title { flex: 1; }
    .empty { color: var(--muted); margin: 0 0 12px; }
    #error {
      margin-bottom: 16px;
      padding: 12px 14px;
      background: #f8e4df;
      border: 1px solid #e3b2a8;
    }
    @media (max-width: 640px) {
      h1 { font-size: 32px; }
      .auth-forms, .patron-bar { display: block; }
      li { display: block; }
      .loan-title, .queue-title, .due, .status { display: block; margin: 0 0 6px; white-space: normal; }
      .branch-preferences { margin: 12px 0; }
      thead { display: none; }
      #catalog tr { display: grid; grid-template-columns: 40px 1fr; column-gap: 14px; padding: 12px 0; border-top: 1px solid var(--line); }
      #catalog td { grid-column: 2; padding: 0 0 4px; border: 0; }
      #catalog td:first-child { grid-column: 1; grid-row: 1 / span 6; }
      .branches li { display: flex; }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>Library desk</h1>
      <p class="lede">Sign in to borrow a book, return it, or join the waitlist.</p>
    </header>
    <p id="error" role="alert" hidden></p>
    <div class="auth-forms">
      <form id="signin-form">
        <h2>Sign in</h2>
        <label for="signin-username">Username</label>
        <input id="signin-username" name="username" type="text" autocomplete="username" required>
        <label for="signin-password">Password</label>
        <input id="signin-password" name="password" type="password" autocomplete="current-password" required>
        <button type="submit">Sign in</button>
      </form>
      <form id="signup-form">
        <h2>Create an account</h2>
        <label for="signup-username">Username</label>
        <input id="signup-username" name="username" type="text" autocomplete="username" required>
        <label for="signup-password">Password</label>
        <input id="signup-password" name="password" type="password" autocomplete="new-password" required>
        <button type="submit">Create account</button>
      </form>
    </div>
    <div id="patron-view" hidden>
      <div class="patron-bar">
        <p>Signed in as <span id="active-member"></span></p>
        <div class="branch-preferences">
          <label for="home-branch">Home branch</label>
          <select id="home-branch">
            <option value="" disabled selected>Choose a branch</option>
            ${branchOptions}
          </select>
          <label for="branch-filter">Catalog shows</label>
          <select id="branch-filter" disabled>
            <option value="all">Every branch</option>
            <option value="home">My home branch</option>
          </select>
        </div>
        <button type="button" id="signout-btn" hidden>Sign out</button>
      </div>
    </div>
    <section>
      <h2>Catalog</h2>
      <form id="search-form" role="search" action="/" method="get">
        <label for="search">Search by title, author, or ISBN</label>
        <div class="search-row">
          <input id="search" name="q" type="search" value="${escapeHtml(query)}" autocomplete="off">
          <button type="submit">Search</button>
        </div>
      </form>
      <table>
        <thead>
          <tr><th>Cover</th><th>Title</th><th>Author</th><th>Available</th><th>Shelf</th><th>Branches</th><th></th></tr>
        </thead>
        <tbody id="catalog">
          ${catalogRows}
        </tbody>
      </table>
      <p id="catalog-empty" class="empty" role="status"${books.length > 0 ? ' hidden' : ''}>Nothing matched.</p>
    </section>
    <div id="patron-activity" hidden>
      <section>
        <h2>Loans</h2>
        <p id="loans-empty" class="empty">No current loans.</p>
        <ul id="loans"></ul>
      </section>
      <section>
        <h2>Transfers</h2>
        <p id="transfers-empty" class="empty">No active transfers.</p>
        <ul id="transfers"></ul>
      </section>
      <section>
        <h2>Holds and reservations</h2>
        <p id="queue-empty" class="empty">No active waitlist items.</p>
        <ul id="queue"></ul>
      </section>
    </div>
  </main>
  <script>
${clientScript}
  </script>
</body>
</html>
`;
}

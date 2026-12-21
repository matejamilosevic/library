import { bestStockedBranch, getBook } from './catalog.js';
import { todayIsoDate } from './holds.js';
import { releaseCopy } from './loans.js';
import { getHomeBranch, getMember } from './members.js';
import type { BookId, MemberId, Transfer, TransferId } from './types.js';

const PICKUP_DAYS = 7;

const transfers = new Map<TransferId, Transfer>();
let sequence = 0;

export function isReadyForPickup(transfer: Transfer): boolean {
  return transfer.status === `Ready at ${transfer.destinationBranch}`;
}

function isActive(transfer: Transfer): boolean {
  return transfer.status === 'Requested' || transfer.status === 'In transit' || isReadyForPickup(transfer);
}

export function getActiveTransfersForBook(bookId: BookId): Transfer[] {
  return [...transfers.values()].filter((transfer) => transfer.bookId === bookId && isActive(transfer));
}

export function getActiveTransferForBook(bookId: BookId, memberId?: MemberId): Transfer | undefined {
  processTransferExpirations();
  return getActiveTransfersForBook(bookId).find((transfer) => !memberId || transfer.memberId === memberId);
}

export function listTransfersForMember(memberId: MemberId): Transfer[] {
  processTransferExpirations();
  return [...transfers.values()].filter((transfer) => transfer.memberId === memberId);
}

function findTransfer(transferId: TransferId): Transfer {
  processTransferExpirations();
  const transfer = transfers.get(transferId);
  if (!transfer) {
    throw new Error(`transfer_not_found:${transferId}`);
  }
  return transfer;
}

export function requestTransfer(input: { bookId: BookId; memberId: MemberId }): Transfer {
  const book = getBook(input.bookId);
  if (!book) {
    throw new Error(`unknown_book:${input.bookId}`);
  }
  if (!getMember(input.memberId)) {
    throw new Error(`unknown_member:${input.memberId}`);
  }

  const homeBranch = getHomeBranch(input.memberId);
  const home = book.branches.find((entry) => entry.branch === homeBranch);
  if (!home) {
    throw new Error(`home_branch_not_set:${input.memberId}`);
  }
  if (home.freeCopies > 0) {
    throw new Error(`home_branch_has_copies:${input.bookId}`);
  }

  const source = bestStockedBranch(book.branches);
  if (!source) {
    throw new Error(`no_transferable_copies:${input.bookId}`);
  }
  if (getActiveTransferForBook(input.bookId, input.memberId)) {
    throw new Error(`duplicate_transfer:${input.memberId}:${input.bookId}`);
  }

  // Recording the transfer is what takes the copy off the source shelf: free counts are read from these records.
  sequence += 1;
  const transfer: Transfer = {
    id: `trans-${sequence}`,
    bookId: input.bookId,
    memberId: input.memberId,
    sourceBranch: source.branch,
    destinationBranch: home.branch,
    status: 'Requested',
    createdAt: new Date().toISOString(),
    dispatchedAt: null,
    readyAt: null,
    expiresAt: null,
    cancelledAt: null,
    fulfilledAt: null,
  };
  transfers.set(transfer.id, transfer);
  return transfer;
}

export function dispatchTransfer(transferId: TransferId): Transfer {
  const transfer = findTransfer(transferId);
  if (transfer.status !== 'Requested') {
    throw new Error(`invalid_transfer_state:${transferId}`);
  }
  transfer.status = 'In transit';
  transfer.dispatchedAt = new Date().toISOString();
  return transfer;
}

export function receiveTransfer(transferId: TransferId): Transfer {
  const transfer = findTransfer(transferId);
  if (transfer.status !== 'In transit') {
    throw new Error(`invalid_transfer_state:${transferId}`);
  }
  transfer.status = `Ready at ${transfer.destinationBranch}`;
  transfer.readyAt = new Date().toISOString();
  transfer.expiresAt = todayIsoDate(PICKUP_DAYS);
  return transfer;
}

export function fulfillTransfer(transferId: TransferId): Transfer {
  const transfer = findTransfer(transferId);
  if (!isReadyForPickup(transfer)) {
    throw new Error(`invalid_transfer_state:${transferId}`);
  }
  transfer.status = 'fulfilled';
  transfer.fulfilledAt = new Date().toISOString();
  return transfer;
}

export function cancelTransfer(transferId: TransferId): Transfer {
  const transfer = findTransfer(transferId);
  if (transfer.status === 'In transit' || isReadyForPickup(transfer)) {
    throw new Error(`transfer_already_in_transit:${transferId}`);
  }
  if (transfer.status !== 'Requested') {
    throw new Error(`invalid_transfer_state:${transferId}`);
  }
  transfer.status = 'cancelled';
  transfer.cancelledAt = new Date().toISOString();
  releaseCopy(transfer.bookId, transfer.sourceBranch);
  return transfer;
}

export function processTransferExpirations(currentDate = todayIsoDate()): Transfer[] {
  const expired = [...transfers.values()].filter(
    (transfer) => isReadyForPickup(transfer) && transfer.expiresAt !== null && transfer.expiresAt < currentDate,
  );
  for (const transfer of expired) {
    transfer.status = 'returned/expired';
    releaseCopy(transfer.bookId, transfer.sourceBranch, currentDate);
  }
  return expired;
}

export function resetTransfersForTests(): void {
  transfers.clear();
  sequence = 0;
}

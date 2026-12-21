# Technical Plan

- Work item: LIB-29 (6e46fa63-04e2-4f50-a7eb-3860c240d6c6)
- Category: technical_plan
- Version: 94e0df09-dca4-499e-9ab8-53d66b4f2fb2
- Approval status: approved
- Approved at: 2026-12-16T16:09:31.468Z
- Approved by: Mateja Milosevic (a60f8343-5bb4-43b1-b676-35b91cf79f72)
- Evaluation time: 2026-12-16T16:11:24.050Z
- Source: https://staging.codemerlin.ai/work-items/6e46fa63-04e2-4f50-a7eb-3860c240d6c6?tab=technical_plan

## Technical approach

**Change magnitude: LARGE**

### Current state vs target state
Currently, `matejamilosevic/library` provides a single-node in-memory library management service with JSON file persistence for member accounts (`data/accounts.json`). The catalog (`src/catalog.ts`) maintains static records containing only `id`, `isbn`, `title`, `author`, and aggregate `copies`. The desk UI (`src/desk.ts`) and HTTP routing (`src/http.ts`) support sign-in, sign-up, loans, holds, and reservations, but lack keyword search querying across title, author, and undashed ISBN, cover thumbnails, shelf locations, and multi-branch inventory tracking. Member accounts (`src/members.ts`) track only credentials and creation timestamps, with no branch affiliation, view preferences, or role distinctions (`patron` vs `staff`).

In the target state:
1. **Branch-Aware Catalog & Keyword Search**: Catalog records in `src/catalog.ts` and `src/types.ts` are enriched with `coverThumbnail` (optional URL string), `shelfLocation` (string), and `branches: BranchInventory[]` tracking branch-level total and free copies. `listBooks` accepts an optional keyword query string `q` and an optional branch filter `branch`. Matching checks case-insensitive substrings against `title`, `author`, and normalized ISBN (with hyphens and spaces stripped via `replace(/[-\s]/g, '')`). When `q` is omitted or empty, all books are returned; when a search matches zero titles, an empty array is returned. In `src/desk.ts`, an empty result renders an empty table body along with the exact text “Nothing matched.” Public catalog endpoints (`GET /books`, `GET /books/:id-or-isbn`) remain publicly accessible without requiring session tokens.
2. **Title Presentation**: In both the initial server-rendered HTML and client-rendered script (`src/desk.ts`), each book row renders a cover thumbnail image (or a plain placeholder element when `coverThumbnail` is omitted/null), shelf location text, home branch name for each branch copy group, and branch breakdowns displaying `{total} books, {free} free` (e.g. `10 books, 6 free`).
3. **Staff Role & Member Home Branch Persistence**: `MemberAccount` and `MemberAccountPublic` in `src/types.ts` are extended with `role?: 'patron' | 'staff'` (defaulting to `'patron'`), `homeBranch?: string`, and `catalogBranchFilter?: 'home' | 'all'`. New authenticated endpoints `PATCH /members/:id/preferences` in `src/http.ts` and `src/members.ts` persist branch preferences to `accounts.json` across server restarts and sessions. `src/members.ts` introduces `isStaffMember(accountId)` and helper functions for staff role evaluation, while `src/http.ts` introduces `requireStaffMember(headers)` to restrict administrative operations.
4. **Inter-Branch Transfer Lifecycle & State Progression**: A new domain module `src/transfers.ts` manages transfer records through sequential lifecycle states: “Requested”, “In transit”, and “Ready at {branch}” (where `{branch}` interpolates the destination home branch name). Transfers are initiated via `requestTransfer({ bookId, memberId })` (exposed at `POST /transfers`) only when the patron's home branch has 0 free copies and at least one external branch has 1 or more free copies (allocating from the external branch with the highest free inventory). To progress transfers through the flow:
   - `dispatchTransfer(transferId)` (exposed at `POST /transfers/:id/dispatch`) transitions an active transfer from “Requested” to “In transit”.
   - `receiveTransfer(transferId)` (exposed at `POST /transfers/:id/receive`) transitions the transfer from “In transit” to “Ready at {branch}”, recording `readyAt` and setting a 7-day pickup deadline (`expiresAt` = today + 7 calendar days).
   - `processTransferExpirations(currentDate)` deterministically inspects transfers in “Ready at {branch}” whose 7-day window has elapsed without checkout, transitions their status to returned/expired, and restores the source branch's inventory.
5. **Checkout Exclusivity & Staff Cancellation**: `src/loans.ts:checkout` is updated to inspect active transfers; copies currently in transit or held under a transfer hold cannot be checked out by any patron other than the designated transfer recipient. Staff members can cancel transfers via `POST /transfers/:id/cancel` (calling `cancelTransfer(transferId)` in `src/transfers.ts`) if and only if the transfer remains strictly in the “Requested” state, which releases the reserved copy back to the source branch's available inventory. Cancellation attempts by non-staff accounts return `403 forbidden`, and staff cancellation attempts for transfers already in “In transit” or “Ready at {branch}” are rejected with `409 Conflict` (`transfer_already_in_transit`).

### Research decisions
- **Dedicated Transfer Domain Module**: Implemented in `src/transfers.ts` mirroring established patterns in `src/holds.ts` and `src/reservations.ts`. This encapsulates transfer state transitions (`requestTransfer`, `dispatchTransfer`, `receiveTransfer`, `cancelTransfer`), expiry checking, and copy reservations cleanly without bloating `src/loans.ts`.
- **Staff Role Authorization**: Added `role?: 'patron' | 'staff'` to `MemberAccount` in `src/types.ts` and persisted in `data/accounts.json`. Handled in `src/http.ts` via `requireStaffMember` to satisfy staff-only transfer cancellation requirements without separate credentials or databases.
- **Explicit Lifecycle Trigger Endpoints**: Added `POST /transfers/:id/dispatch` and `POST /transfers/:id/receive` to provide deterministic progression between “Requested”, “In transit”, and “Ready at {branch}”.

### Component / module ownership
- `src/types.ts`: Owns data types for `BranchInventory`, `Transfer`, `TransferStatus`, `MemberAccount`, and extended `Book` fields.
- `src/catalog.ts`: Owns catalog inventory data, multi-field search filtering, and branch copy calculations.
- `src/members.ts`: Owns member account preference updates, staff role checks, and JSON file persistence.
- `src/transfers.ts`: Owns transfer creation, state progression (`dispatchTransfer`, `receiveTransfer`), pickup deadline expiration, and cancellation.
- `src/loans.ts`: Owns loan checkout validation, integrating transfer hold exclusivity checks.
- `src/http.ts`: Owns REST endpoint routing, query parameter parsing, authorization enforcement (`requireStaffMember`), and HTTP status codes.
- `src/desk.ts`: Owns server and client desk UI rendering, search bar, branch filter dropdown, thumbnail placeholders, and transfer action buttons.
- `src/index.ts`: Re-exports domain symbols for external callers.
- `test/catalog.test.ts` & `test/http.test.ts`: Verify catalog search, transfer lifecycle, staff cancellation, and desk UI rendering.

### Multi-tenancy and Isolation
Every member action operates within the context of the authenticated session account (`accountId`). Inter-branch transfers are tied to `memberId`; only the requesting member can pick up held transfer copies, and non-staff attempts to perform staff actions return `403 forbidden` via `requireStaffMember` in `src/http.ts`.

## Affected components
- **matejamilosevic/library** — Updates core library system: adds multi-branch inventory, catalog search, cover placeholders, member home branch persistence, staff authorization, transfer domain lifecycle endpoints, and desk interface controls.

## Affected component allowlist
- `matejamilosevic/library:src/types.ts` (modify) `Book`
- `matejamilosevic/library:src/catalog.ts` (modify) `listBooks`
- `matejamilosevic/library:src/members.ts` (modify) `updateMemberPreferences`
- `matejamilosevic/library:src/transfers.ts` (create) `requestTransfer`
- `matejamilosevic/library:src/loans.ts` (modify) `checkout`
- `matejamilosevic/library:src/http.ts` (modify) `handleRequest`
- `matejamilosevic/library:src/desk.ts` (modify) `renderDeskHtml`
- `matejamilosevic/library:src/index.ts` (modify) `requestTransfer`
- `matejamilosevic/library:test/catalog.test.ts` (modify) `catalog`
- `matejamilosevic/library:test/http.test.ts` (modify) `http`

## Data model changes

1. **`src/types.ts:Book`** (Modified):
   - `coverThumbnail?: string | null`: URL to book cover image or null/undefined for placeholder.
   - `shelfLocation: string`: Physical shelving location string (e.g. `Shelf A-12`).
   - `branches: BranchInventory[]`: Array of branch inventory records.

2. **`src/types.ts:BranchInventory`** (New):
   - `branch: string`: Branch identifier/name (e.g. `Central`, `North`, `West`).
   - `totalCopies: number`: Total copies owned by this branch.
   - `freeCopies: number`: Available copies not currently checked out or locked in transfer.

3. **`src/types.ts:MemberAccount` and `MemberAccountPublic`** (Modified):
   - `role?: 'patron' | 'staff'`: User authorization role, defaulting to `'patron'`.
   - `homeBranch?: string`: Saved patron home branch name.
   - `catalogBranchFilter?: 'home' | 'all'`: Saved catalog scoping preference.

4. **`src/types.ts:Transfer`** (New):
   - `id: string`: Unique transfer ID (`trans-{seq}`).
   - `bookId: BookId`: ID of the transferred book.
   - `memberId: MemberId`: ID of the requesting patron.
   - `sourceBranch: string`: Originating branch with available inventory.
   - `destinationBranch: string`: Patron's home branch.
   - `status: 'Requested' | 'In transit' | string`: Transfer state (`Requested`, `In transit`, or `Ready at {branch}`).
   - `createdAt: string`: ISO timestamp.
   - `dispatchedAt: string | null`: ISO timestamp when transitioned to `In transit`.
   - `readyAt: string | null`: ISO timestamp when arrived at destination branch.
   - `expiresAt: string | null`: ISO date string (readyAt + 7 days) representing pickup window.
   - `cancelledAt: string | null`: ISO timestamp if cancelled.
   - `fulfilledAt: string | null`: ISO timestamp when checked out.

5. **Persistence**: `data/accounts.json` stores the updated `MemberAccount` shape including `role`, `homeBranch`, and `catalogBranchFilter`. Transfer records and active branch inventories remain in-memory conforming to existing repository architecture.

## API changes

1. **`GET /books`** (Modified):
   - Query Parameters: `q` (optional search query matching title, author, or ISBN), `branch` (optional branch name filter).
   - Authentication: Public (none required).
   - Response (200 OK): `{ books: Book[] }` with cover thumbnail, shelf location, and branch inventory breakdowns formatted as `{total} books, {free} free`.

2. **`PATCH /members/:id/preferences`** (New):
   - Authentication: Session Bearer token (acting member must match `:id`).
   - Request Body: `{ homeBranch?: string, catalogBranchFilter?: 'home' | 'all' }`
   - Response (200 OK): `{ account: MemberAccountPublic }`
   - Errors: `401 unauthorized`, `403 forbidden`, `404 member_not_found`.

3. **`POST /transfers`** (New):
   - Authentication: Session Bearer token.
   - Request Body: `{ bookId: string, memberId: string }`
   - Response (201 Created): `{ transfer: Transfer }` with initial status `Requested`.
   - Errors: `400 missing_book_or_member`, `401 unauthorized`, `403 forbidden`, `404 unknown_book`, `409 home_branch_has_copies`, `409 no_transferable_copies`.

4. **`POST /transfers/:id/dispatch`** (New):
   - Authentication: Session Bearer token.
   - Response (200 OK): `{ transfer: Transfer }` with status `In transit`.
   - Errors: `401 unauthorized`, `404 transfer_not_found`, `409 invalid_transfer_state`.

5. **`POST /transfers/:id/receive`** (New):
   - Authentication: Session Bearer token.
   - Response (200 OK): `{ transfer: Transfer }` with status `Ready at {branch}` and `expiresAt` set to 7 days in future.
   - Errors: `401 unauthorized`, `404 transfer_not_found`, `409 invalid_transfer_state`.

6. **`POST /transfers/:id/cancel`** (New):
   - Authentication: Session Bearer token verified with `requireStaffMember` (`role === 'staff'`).
   - Request Body: `{}`
   - Response (200 OK): `{ transfer: Transfer }` with status `cancelled`.
   - Errors: `401 unauthorized`, `403 forbidden` (when not staff), `404 transfer_not_found`, `409 transfer_already_in_transit` (when status is `In transit` or `Ready at {branch}`).

7. **`GET /members/:id/transfers`** (New):
   - Authentication: Session Bearer token (acting member matching `:id`).
   - Response (200 OK): `{ transfers: Transfer[] }`
   - Errors: `401 unauthorized`, `403 forbidden`.

## Migration / rollout

1. Storage migration for existing `data/accounts.json`: When loading `data/accounts.json` in `src/members.ts:loadAccounts()`, default `role` to `'patron'`, `homeBranch` to `undefined`, and `catalogBranchFilter` to `'all'` if absent in existing records. Re-saving via `persistAccounts()` cleanly retains the new optional attributes without breaking existing user data.
2. In-memory components are deployed in a single service restart.
3. Rollback: If rolled back, existing `data/accounts.json` remains backwards compatible because extra fields `role`, `homeBranch`, and `catalogBranchFilter` are ignored by older versions.

## Operational considerations

- **In-Memory Expiry Processing**: Expired transfers (`expiresAt < today`) are lazily processed on transfer lookup, catalog listing, and checkout, exactly mirroring `processHoldExpiration` in `src/holds.ts`.
- **Staff Role Administration**: Staff role can be assigned via account seed or administrative script, ensuring non-staff cannot trigger `POST /transfers/:id/cancel`.
- **Observability**: Standard warning logs are written to `process.stderr` for unauthorized transfer cancellations, forbidden operations, or missing accounts.
- **No External Timers**: Avoids unmanaged `setInterval` loops in Node runtime; pickup window checks execute deterministically on read/write operations.

## Repository Matrix
| Repository Name | Needs Change | Role | Suggested Ship Order |
| --- | --- | --- | --- |
| matejamilosevic/library | Yes | Full-stack implementation of catalog search, branch inventory, home branch preferences, staff role authorization, transfer lifecycle, and desk UI | 1 |

## Repository scope
All changes are confined to the single authoritative repository `matejamilosevic/library`. No other repositories are involved or impacted.

## Risks
1. **Condition**: Race condition if two patrons simultaneously request a transfer for the last free copy at an external branch. **Blast radius**: Double allocation of a physical book. **Mitigation**: Synchronously decrement the source branch's `freeCopies` count within `requestTransfer` atomic execution before returning 201 Created.
2. **Condition**: Concurrent checkout attempt while a book is marked in transit or held at destination. **Blast radius**: A walk-in patron at the source branch checks out a book scheduled for transfer. **Mitigation**: `src/loans.ts:checkout` verifies transfer locks on physical copies; any copy assigned to an active transfer is excluded from available shelf checkout.
3. **Condition**: Patron abandons transferred book at destination branch. **Blast radius**: Physical book remains locked in destination hold indefinitely. **Mitigation**: 7-calendar-day pickup window enforced via `expiresAt`; upon expiration, copy status transitions to returned/expired and source branch availability is restored.
4. **Condition**: Non-staff account attempts to cancel a transfer or staff attempts to cancel an item already in transit or ready for pickup. **Blast radius**: Unauthorized cancellation or desynchronization between physical courier transit and digital status. **Mitigation**: `requireStaffMember` enforces staff role verification, and `cancelTransfer` strictly validates `status === 'Requested'`, rejecting any cancellation of items in subsequent states with HTTP 409 Conflict.

## Alternatives considered
1. **Embedding Transfers inside `src/holds.ts`**: Considered extending the existing hold queue to support cross-branch transfers. Rejected because holds represent FIFO queues for titles with zero overall availability, whereas transfers represent point-to-point physical inventory movement for titles with available stock at external branches. Keeping them in `src/transfers.ts` maintains clean separation of concerns.
2. **Storing Branch Preferences in Browser LocalStorage**: Considered saving home branch preferences solely in browser client script. Rejected because requirement FR-006 and AC-005 mandate that home branch preferences persist across server restarts, sessions, and sign-outs on the member account profile in backend storage.

## Requirement mapping
- **FR-001** — addressed: Planned: in `src/catalog.ts:listBooks` and `src/http.ts`, extend catalog lookup so title, author, and ISBN query filtering ignores hyphens and spaces.
- **FR-002** — addressed: Planned: in `src/catalog.ts:listBooks` and `src/http.ts`, return the full catalog of books whenever the search query parameter is omitted or empty.
- **FR-003** — addressed: Planned: in `src/desk.ts:renderDeskHtml`, display an empty table and the exact text “Nothing matched.” when no catalog titles match the search term.
- **FR-004** — addressed: Planned: in `src/http.ts:handleRequest`, ensure catalog listing and search routes under `GET /books` remain publicly accessible before patron sign-in.
- **FR-005** — addressed: Planned: in `src/catalog.ts` and `src/desk.ts`, render cover thumbnails or plain placeholders, shelf locations, and branch availability formatted as `{total} books, {free} free`.
- **FR-006** — addressed: Planned: in `src/members.ts:registerMemberAccount` and preference updating, store one home branch in the member account profile and persist it in `accounts.json`.
- **FR-007** — addressed: Planned: in `src/desk.ts` and `src/members.ts`, let authenticated patrons toggle between limiting the catalog to their home branch or displaying every branch, saving the choice to their account.
- **FR-008** — addressed: Planned: in `src/transfers.ts:requestTransfer`, allow patrons whose home branch has 0 free copies of a title to initiate a transfer when another branch has at least 1 free copy.
- **FR-009** — addressed: Planned: in `src/transfers.ts:dispatchTransfer` and `receiveTransfer`, track transfer status transitions through “Requested”, “In transit”, and “Ready at {branch}”.
- **FR-010** — addressed: Planned: in `src/transfers.ts:receiveTransfer` and `processTransferExpirations`, reserve a copy reaching “Ready at {branch}” exclusively for 7 calendar days before expiring it back to the source branch.
- **FR-011** — addressed: Planned: in `src/loans.ts:checkout`, reject checkout attempts by any second patron when a copy is currently in transit or held under an active transfer.
- **FR-012** — addressed: Planned: in `src/transfers.ts:cancelTransfer` and `src/http.ts`, allow staff members to cancel an active transfer if and only if its status is still “Requested”.
- **SC-001** — addressed: Planned: in `test/catalog.test.ts` and `test/http.test.ts`, test search queries matching title, author, or ISBN with or without dashes, and verify zero results render “Nothing matched.”.
- **SC-002** — addressed: Planned: in `test/catalog.test.ts` and `test/http.test.ts`, verify that catalog rows display cover thumbnails or plain placeholders, shelf locations, and counts formatted as `{total} books, {free} free`.
- **SC-003** — addressed: Planned: in `test/http.test.ts`, verify that a patron's home branch selection and catalog branch scoping preference persist across sign-out and re-authentication.
- **SC-004** — addressed: Planned: in `test/http.test.ts`, assert that transfer requests are rejected when the home branch has free copies or no other branch has free copies.
- **SC-005** — addressed: Planned: in `test/http.test.ts`, verify transfers progress through “Requested”, “In transit”, and “Ready at {branch}”, remaining held for the requester for 7 days.
- **SC-006** — addressed: Planned: in `test/http.test.ts`, verify that staff can cancel a transfer in “Requested” state, but cancellation is rejected if the transfer is “In transit” or “Ready at {branch}”.

## ADR references

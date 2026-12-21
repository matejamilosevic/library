# Tasks

- Work item: LIB-29 (6e46fa63-04e2-4f50-a7eb-3860c240d6c6)
- Category: tasks
- Version: e668dbe5-10ce-48a1-97ea-ba083d1a256a
- Approval status: approved
- Approved at: 2026-12-16T16:09:36.538Z
- Approved by: Mateja Milosevic (a60f8343-5bb4-43b1-b676-35b91cf79f72)
- Evaluation time: 2026-12-16T16:11:24.969Z
- Source: https://staging.codemerlin.ai/work-items/6e46fa63-04e2-4f50-a7eb-3860c240d6c6?tab=tasks

## matejamilosevic/library

### Task 1: Define domain types for branch inventory, transfer records, and member preferences
- Done when:
  - `src/types.ts` defines `BranchInventory` with `branch: string`, `totalCopies: number`, and `freeCopies: number`
  - `src/types.ts` defines `Transfer` and `TransferStatus` tracking states "Requested", "In transit", and "Ready at {branch}", with timestamps `createdAt`, `dispatchedAt`, `readyAt`, `expiresAt`, `cancelledAt`, and `fulfilledAt`
  - `src/types.ts` updates `Book` with optional `coverThumbnail?: string | null`, `shelfLocation: string`, and `branches: BranchInventory[]`
  - `src/types.ts` updates `MemberAccount` and `MemberAccountPublic` with `role?: 'patron' | 'staff'`, `homeBranch?: string`, and `catalogBranchFilter?: 'home' | 'all'`
  - `src/index.ts` re-exports the updated and newly declared types

### Task 2: Implement member home branch and branch filter preference persistence
- Done when:
  - `src/members.ts` adds `updateMemberPreferences(accountId, preferences)` updating `homeBranch` and `catalogBranchFilter` on `MemberAccount`
  - `src/members.ts` persists `homeBranch`, `catalogBranchFilter`, and `role` to `data/accounts.json`
  - `src/members.ts` defaults missing `role` to `'patron'` and `catalogBranchFilter` to `'all'` during JSON deserialization
  - `src/members.ts` adds staff verification helper `isStaffMember(accountId)`
  - `src/http.ts` provides `requireStaffMember(headers)` and routes `PATCH /members/:id/preferences` returning HTTP 200 with updated `MemberAccountPublic`

### Task 3: [US1] Implement multi-field catalog search, ISBN hyphen normalization, and branch inventory breakdowns
- Done when:
  - `src/catalog.ts` seeds books with `coverThumbnail`, `shelfLocation`, and `branches: BranchInventory[]`
  - `src/catalog.ts:listBooks(query?: string, branch?: string)` filters case-insensitively across `title`, `author`, and ISBN (ignoring hyphens and spaces via `replace(/[-\s]/g, '')`)
  - `src/catalog.ts:listBooks` returns the full catalog when query is empty or omitted (FR-002)
  - `src/catalog.ts:listBooks` returns an empty array when no titles match (FR-003)
  - `src/http.ts` routes `GET /books?q={query}&branch={branch}` publicly without authentication (FR-004) returning branch inventory and `{total} books, {free} free` summaries

### Task 4: [US1] Update desk UI for catalog search, cover placeholders, and 'Nothing matched.' display
- Done when:
  - `src/desk.ts` adds a search input field and debounce/submit handler executing catalog search
  - `src/desk.ts` renders an empty table and the exact text "Nothing matched." when search results are empty (FR-003, AC-003)
  - `src/desk.ts` renders a cover thumbnail image for titles with `coverThumbnail` and a plain placeholder element when cover thumbnail is null or absent (FR-005, AC-004)
  - `src/desk.ts` renders the shelf location and each branch's copy breakdown formatted as e.g. `10 books, 6 free` (FR-005, AC-004, SC-002)
  - Catalog search and table display function before patron sign-in (FR-004)

### Task 5: [US2] Add patron home branch selection and branch-scoped catalog view
- Done when:
  - `src/desk.ts` renders home branch selector and catalog view mode toggle ("home" vs "all branches") for authenticated patrons
  - Selecting a home branch posts `PATCH /members/:id/preferences` with `homeBranch` (FR-006, AC-005)
  - Toggling catalog scoping between home branch and every branch posts `PATCH /members/:id/preferences` with `catalogBranchFilter` (FR-007, AC-006)
  - When scoped to home branch, `GET /books?branch={homeBranch}` restricts displayed availability to the patron's home branch
  - Preferences stick for the account and restore upon signing back in (SC-003)

### Task 6: [US3] Implement transfer domain module with lifecycle states and 7-day pickup deadline
- Done when:
  - `src/transfers.ts` implements `requestTransfer({ bookId, memberId })` validating that requester's home branch has 0 free copies and another branch has >= 1 free copies, allocating from the external branch with highest free inventory and creating transfer in state "Requested" (FR-008, FR-009, AC-007, SC-004)
  - `src/transfers.ts` implements `dispatchTransfer(transferId)` advancing status from "Requested" to "In transit" (FR-009, AC-008)
  - `src/transfers.ts` implements `receiveTransfer(transferId)` advancing status to "Ready at {branch}" with `expiresAt` set to 7 calendar days from receipt (FR-009, FR-010, AC-008, AC-009, SC-005)
  - `src/transfers.ts` implements `processTransferExpirations(currentDate)` returning uncollected copies to their source branch after 7 days and setting status to returned/expired (FR-010, AC-010)
  - `src/transfers.ts` exposes transfer query helpers `getActiveTransferForBook(bookId)` and `listTransfersForMember(memberId)`
  - `src/index.ts` re-exports transfer domain functions

### Task 7: [US3] Expose transfer endpoints and transfer action triggers in HTTP router and desk UI
- Done when:
  - `src/http.ts` routes `POST /transfers` returning HTTP 201 with `{ transfer }` or 409 `home_branch_has_copies` / `no_transferable_copies`
  - `src/http.ts` routes `POST /transfers/:id/dispatch` returning HTTP 200 with status "In transit"
  - `src/http.ts` routes `POST /transfers/:id/receive` returning HTTP 200 with status "Ready at {branch}"
  - `src/http.ts` routes `GET /members/:id/transfers` returning member transfer records
  - `src/desk.ts` renders transfer request buttons on catalog items when home branch has 0 free copies and external branch has stock, and displays active transfer states ("Requested", "In transit", "Ready at {branch}") in patron view

### Task 8: [US4] Enforce checkout exclusivity for transferred copies and staff-only cancellation
- Done when:
  - `src/loans.ts:checkout` verifies transfer status for `bookId`; if a copy is in transit or held under a transfer hold for patron A, any checkout attempt by patron B is rejected with 409 `copy_held_for_other_member` (FR-011, AC-011, SC-005)
  - `src/loans.ts:checkout` allows patron A to check out the held transfer copy and marks the transfer fulfilled
  - `src/transfers.ts:cancelTransfer(transferId)` cancels the transfer and restores source branch inventory if and only if status is strictly "Requested" (FR-012, AC-012, SC-006)
  - `src/transfers.ts:cancelTransfer` throws 409 `transfer_already_in_transit` if status has advanced to "In transit" or "Ready at {branch}" (FR-012, AC-013, SC-006)
  - `src/http.ts` routes `POST /transfers/:id/cancel` protected with `requireStaffMember`, returning 401 for unauthenticated, 403 for non-staff patrons, and 409 if already in transit

### Task 9: Verify catalog search by title, author, and dashed or undashed ISBN before sign-in
- Kind: Repo Validation
- Done when:
  - Unit tests in `test/catalog.test.ts` verify search by title substring "Odyssey", author substring "Austen", dashed ISBN "978-0-14-044913-6", and undashed ISBN "9780140449136"
  - Integration tests in `test/http.test.ts` verify `GET /books?q=...` works without authentication
  - Focused vitest run passes for catalog search

### Task 10: Verify clear search displays full catalog and unmatched query renders Nothing matched
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` asserts that clearing or omitting search query returns all seeded catalog titles
  - `test/http.test.ts` asserts that searching for "NonexistentTitleQuery99" renders an empty table body and exact text "Nothing matched."
  - Focused vitest run passes

### Task 11: Verify catalog rows display cover thumbnail or placeholder, shelf location, and branch counts
- Kind: Repo Validation
- Done when:
  - `test/catalog.test.ts` and `test/http.test.ts` assert that book rows include shelf location and branch counts formatted as "{total} books, {free} free"
  - Assert that titles with cover URLs render cover thumbnail elements and titles without render plain placeholder elements
  - Focused vitest run passes

### Task 12: Verify authenticated patron saves home branch and preference persists across sessions
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` sends `PATCH /members/m-1/preferences` with `homeBranch: "North"` and asserts 200 response with updated account profile
  - Signs out, reloads accounts from disk, and signs back in, asserting `homeBranch: "North"` remains active on the loaded profile
  - Focused vitest run passes

### Task 13: Verify patron toggles catalog view between home branch and every branch
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` sets `catalogBranchFilter: "home"` and verifies `GET /books?branch=North` filters availability to North branch copies
  - Updates `catalogBranchFilter` to "all" and verifies `GET /books` returns copy breakdowns across all branches
  - Focused vitest run passes

### Task 14: Verify requesting transfer when home branch has zero free copies and another branch has stock
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` sets home branch to "Central" for "m-1" where book "b-2" has 0 free copies and "North" has 1 free copy
  - Posts `POST /transfers` with `bookId: "b-2"` and `memberId: "m-1"`, asserting 201 Created, status "Requested", sourceBranch "North", and destinationBranch "Central"
  - Focused vitest run passes

### Task 15: Verify transfer request rejection when home branch has copies or no external branch has stock
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` asserts transfer request for "b-1" (which has free copies at "Central") is rejected with 409 `home_branch_has_copies`
  - Asserts transfer request for "b-4" (0 free copies across all branches) is rejected with 409 `no_transferable_copies`
  - Focused vitest run passes

### Task 16: Verify transfer status progression through Requested, In transit, and Ready at branch
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` calls `POST /transfers/:id/dispatch` on a "Requested" transfer and asserts status "In transit"
  - Calls `POST /transfers/:id/receive` and asserts exact status label "Ready at Central" and `expiresAt` set to 7 days ahead
  - Focused vitest run passes

### Task 17: Verify held transfer copy expires after 7 days and returns to source branch
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` sets up a transfer in "Ready at Central" with 7-day pickup deadline
  - Simulates 7 calendar days elapsing and runs transfer expiration processing
  - Asserts transfer status transitions to returned/expired and source branch ("North") inventory count is restored
  - Focused vitest run passes

### Task 18: Verify second patron checkout is rejected while copy is in transit or held under transfer
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` sets up transfer of "b-2" ready for "m-1"
  - Patron "m-2" attempts `POST /loans` for "b-2" and is rejected with 409 `copy_held_for_other_member`
  - Patron "m-1" submits `POST /loans` for "b-2" and succeeds with 201 Created and transfer marked fulfilled
  - Focused vitest run passes

### Task 19: Verify staff cancels pending transfer in Requested state releasing source inventory
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` creates transfer in "Requested" state
  - Authenticated staff member "m-staff" sends `POST /transfers/:id/cancel` and asserts 200 response with status "cancelled"
  - Asserts source branch free copy count is released back to available inventory
  - Focused vitest run passes

### Task 20: Verify staff cancellation rejection when transfer has advanced past Requested state
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` advances a transfer to "In transit" and attempts staff cancellation, asserting 409 `transfer_already_in_transit`
  - Advances a transfer to "Ready at Central" and attempts staff cancellation, asserting 409 `transfer_already_in_transit`
  - Focused vitest run passes

### Task 21: Verify rejection of unauthorized or non-staff cancellation attempts
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` sends unauthenticated `POST /transfers/:id/cancel` and asserts 401 `unauthorized`
  - Authenticated patron "m-1" (role "patron") sends `POST /transfers/:id/cancel` and asserts 403 `forbidden`
  - Focused vitest run passes

### Task 22: Verify end-to-end multi-branch search, preference scoping, transfer lifecycle, and pickup journey
- Kind: Repo Validation
- Done when:
  - `test/http.test.ts` executes scenario 14: patron "m-1" signs in, sets home branch to "Central", searches catalog for "Pride and Prejudice", requests transfer from "North", verifies dispatch and arrival ("Ready at Central"), verifies rejection of third-party checkout by "m-2", and completes 60-day checkout by "m-1"
  - Focused vitest run passes for the complete e2e journey

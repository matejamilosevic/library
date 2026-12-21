# Specification

- Work item: LIB-29 (6e46fa63-04e2-4f50-a7eb-3860c240d6c6)
- Category: specification
- Version: 6d27c099-302d-4391-8b4b-98c1f1c5c56b
- Approval status: approved
- Approved at: 2026-12-16T15:49:29.789Z
- Approved by: Mateja Milosevic (a60f8343-5bb4-43b1-b676-35b91cf79f72)
- Evaluation time: 2026-12-16T16:11:23.101Z
- Source: https://staging.codemerlin.ai/work-items/6e46fa63-04e2-4f50-a7eb-3860c240d6c6?tab=specification

**Change magnitude: LARGE**

## Outcome

Library patrons can search the catalog across all library branches or filter exclusively by their saved home branch, viewing branch-specific availability counts, shelf locations, and cover thumbnails. When a patron's home branch has no free copies of a title but another branch does, the patron can request an inter-branch transfer; the transfer tracks transit and pickup hold states, protects the transferred copy from checkout by other patrons, enforces a 7-day pickup window before returning unclaimed copies to their source branch, and permits authorized staff to cancel pending requests.

## User Stories

### User Story 1 — Catalog Search and Branch Filtering (Priority: P1)

As a patron, I want to search the catalog by title, author, or ISBN and view branch copy counts or filter by my home branch, so that I can quickly find available copies near me.

**Why this priority**: Discovering title availability across branches is the foundational entry point for both in-person visits and transfer requests.

**Independent Test**: Perform searches before signing in using full titles, partial author names, and ISBNs with and without dashes; verify matching rows show cover thumbnails (or plain placeholders), shelf locations, and per-branch copy counts, and verify that searching for an unknown term renders an empty table with “Nothing matched.”

**Acceptance Scenarios**:

- `AC-001`: Given an unauthenticated or authenticated user on the catalog, When a search query is submitted matching title text, author text, or an ISBN (formatted with or without dashes), Then the catalog displays only matching titles.
- `AC-002`: Given an unauthenticated or authenticated user on the catalog, When the search input is empty or cleared, Then the catalog displays the full catalog of titles.
- `AC-003`: Given an unauthenticated or authenticated user on the catalog, When a search query matches zero titles, Then the catalog displays an empty table and the words “Nothing matched.”
- `AC-004`: Given any title listed in the catalog table, When rendered, Then each title row displays a cover thumbnail (or a plain placeholder if the title has no cover image), a shelf location, the home branch of each copy, and the total and free copy counts per branch formatted as e.g., `10 books, 6 free`.

### User Story 2 — Home Branch Preference (Priority: P2)

As a patron, I want to select and save my home branch and toggle between seeing every branch or only my home branch, so that the catalog defaults to my preferred location across sessions.

**Why this priority**: Personalizing branch preference allows patrons to evaluate local availability instantly and persists across sessions.

**Independent Test**: Sign into a patron account, select a home branch, filter the catalog to that branch, sign out, sign back in, and verify the branch selection and filter choice remain active.

**Acceptance Scenarios**:

- `AC-005`: Given an authenticated patron, When they select a home branch from available branches, Then the selected home branch is saved to their account profile and persists across logins.
- `AC-006`: Given an authenticated patron with a saved home branch, When viewing the catalog, Then they can choose to limit catalog availability to their home branch or display every branch, and this view selection sticks for their account.

### User Story 3 — Inter-Branch Transfer Request and Lifecycle (Priority: P3)

As a patron, I want to request a transfer of a book when my home branch has no free copies but another branch does, so that the book is shipped to my home branch and held for me to check out.

**Why this priority**: Solves the core patron need of obtaining books held at distant branches without traveling.

**Independent Test**: With a patron whose home branch has 0 free copies of a title that has free copies at another branch, submit a transfer request; verify the copy moves from “Requested” to “In transit” to “Ready at {branch}”, becomes held for 7 days, and reverts to the source branch if uncollected.

**Acceptance Scenarios**:

- `AC-007`: Given an authenticated patron whose set home branch has 0 free copies of a book and another branch has at least 1 free copy, When the patron requests a transfer, Then a transfer record is created in the state “Requested”.
- `AC-008`: Given an active transfer request, When transit begins and completes, Then the transfer state progresses to “In transit” and subsequently “Ready at {branch}” where `{branch}` is the receiving home branch name.
- `AC-009`: Given a transfer that reaches the state “Ready at {branch}”, When the copy arrives, Then it is held exclusively for the requesting patron for 7 calendar days.
- `AC-010`: Given a held transfer copy that is not checked out within 7 calendar days, When the hold expires, Then the copy is returned to its source branch and its transfer status is marked returned/expired.

### User Story 4 — Transfer Reservation Exclusivity and Staff Cancellation (Priority: P4)

As library staff and patrons, I want transfer copies to be protected from third-party checkout and allow staff to cancel pending requests, so that inventory integrity and queue rules are preserved.

**Why this priority**: Guarantees that copies in transit or held for a specific patron cannot be intercepted by others, while providing administrative operational control.

**Independent Test**: Attempt a checkout by patron B on a copy currently in transit or held for patron A (must fail), and have staff cancel a transfer in the “Requested” state (must succeed and release the source copy).

**Acceptance Scenarios**:

- `AC-011`: Given a book copy that is currently in transit or held for patron A under an active transfer, When patron B attempts to check out that copy, Then the checkout is rejected.
- `AC-012`: Given an active transfer in the state “Requested”, When library staff submits a cancellation request, Then the transfer is cancelled and the copy is released back to source branch available inventory.
- `AC-013`: Given a transfer that has advanced to “In transit” or “Ready at {branch}”, When a staff cancellation is attempted, Then the request is rejected because cancellation is restricted strictly to requests that are still only requested.

## Functional Requirements

- `FR-001`: Changed: Extend catalog listing and lookup to support keyword query filtering across title, author, and ISBN (with hyphens ignored). [US1, AC-001]
- `FR-002`: Preserved: When no search query is provided, the full catalog of books is returned and rendered. [US1, AC-002]
- `FR-003`: New: When a search query matches no titles, the catalog renders an empty table and the text “Nothing matched.” [US1, AC-003]
- `FR-004`: Preserved: Catalog search and listing operations are accessible publicly prior to patron authentication. [US1, AC-001, AC-002, AC-003]
- `FR-005`: New: Each catalog title entry shall include a cover thumbnail URL or placeholder indicator, shelf location text, and branch-level inventory breakdowns specifying home branch name, total copies, and free copies formatted as `{total} books, {free} free`. If a book has no cover image, a plain placeholder must be displayed. [US1, AC-004]
- `FR-006`: New: The system shall permit authenticated patrons to assign one home branch to their account profile and persist this assignment across server restarts and sessions in account storage. [US2, AC-005]
- `FR-007`: New: The catalog view shall support scoping display to a patron's home branch or showing every branch, persisting the patron's preference for their account. [US2, AC-006]
- `FR-008`: New: Authenticated patrons whose home branch has 0 free copies of a title shall be permitted to initiate a transfer request if at least one other branch has 1 or more free copies. [US3, AC-007]
- `FR-009`: New: Transfers shall track progression through the states “Requested”, “In transit”, and “Ready at {branch}” (interpolating the destination branch name). [US3, AC-007, AC-008]
- `FR-010`: New: Upon reaching “Ready at {branch}”, the copy shall be held exclusively for the requesting patron for 7 calendar days before expiring and initiating return to its source branch. [US3, AC-009, AC-010]
- `FR-011`: Changed: The checkout validation rules shall prevent any patron other than the transfer recipient from checking out a copy currently in transit or held under a transfer hold. [US4, AC-011]
- `FR-012`: New: Library staff shall be permitted to cancel an active transfer if and only if the transfer remains in the “Requested” state. [US4, AC-012, AC-013]

## Success Criteria

- `SC-001`: Catalog search by title substring, author substring, or dashed/undashed ISBN returns all matching titles and renders “Nothing matched.” on zero results. [FR-001, FR-002, FR-003, FR-004]
- `SC-002`: 100% of title rows display cover thumbnails or plain placeholders, shelf locations, and branch copy breakdowns matching `{total} books, {free} free`. [FR-005]
- `SC-003`: Saved home branch preferences and catalog branch-scope filters persist across sign-out and re-authentication for the member account. [FR-006, FR-007]
- `SC-004`: A transfer request cannot be placed if the patron's home branch has free copies or if zero other branches have free copies. [FR-008]
- `SC-005`: Transferred copies display exact state labels “Requested”, “In transit”, and “Ready at {branch}”, and remain reserved exclusively for the requester for 7 days upon arrival. [FR-009, FR-010, FR-011]
- `SC-006`: Staff cancellation succeeds for transfers in “Requested” state and is rejected for transfers in “In transit” or “Ready at {branch}”. [FR-012]

## Edge Cases

- **Zero Free Copies Everywhere**: When neither the home branch nor any other branch has free copies, transfer initiation is unavailable, prompting the patron to place a hold or waitlist reservation.
- **Multiple Source Branches Available**: When more than one external branch has free copies, the transfer allocates from the branch with the highest free inventory count.
- **Simultaneous Checkouts and Transfers**: If the last free copy at a source branch is checked out before a transfer request completes, the transfer creation fails with a conflict error.
- **Pickup Window Expiration**: After 7 calendar days in “Ready at {branch}” without checkout, the transfer transitions to returning status and becomes unavailable for pickup at the destination branch.
- **Unauthorized Transfer Cancellation**: Attempts by standard patrons to cancel transfers or staff attempts to cancel transfers already “In transit” or “Ready at {branch}” return a 403 or 409 conflict error.

## Out of Scope

- Physical vehicle tracking, driver routing, barcode scanning hardware, or real-time GPS telemetry for in-transit items.
- Inter-library loans to external library networks or unaffiliated university systems.
- Patron monetary fees or courier delivery charges for inter-branch transfers.
- Automated branch assignment based on patron geolocation or IP address.

## Source Requirement Coverage

| Source AC | Covered by |
| --- | --- |
| TAC-1 — The catalog can be searched by title, author, or ISBN, with or without dashes in the ISBN. An empty search shows the full catalog. No match shows an empty table and the words “Nothing matched.” Search works before sign-in. | AC-001, AC-002, AC-003, FR-001, FR-002, FR-003, FR-004, SC-001 |
| TAC-2 — Each title row shows a cover thumbnail, a shelf location, the home branch of each copy, and how many total and free copies are in that library (e.g., 10 books, 6 free) at each branch. A title with no cover shows a plain placeholder. | AC-004, FR-005, SC-002 |
| TAC-3 — I can set one home branch. The catalog can be limited to that branch or show every branch. The choice sticks for my account. | AC-005, AC-006, FR-006, FR-007, SC-003 |
| TAC-4 — When my home branch has no free copy and another branch does, I can request a transfer. The copy is in transit, then held for me at my branch for 7 days, then returned to its source branch if I do not check it out. I see the states “Requested,” “In transit,” and “Ready at {branch}.” | AC-007, AC-008, AC-009, AC-010, FR-008, FR-009, FR-010, SC-004, SC-005 |
| TAC-5 — A second patron cannot check out a copy that is in transit or held for me. Staff can cancel a transfer that is still only requested. | AC-011, AC-012, AC-013, FR-011, FR-012, SC-005, SC-006 |

## Current behavior

- `src/catalog.ts` — maintains static in-memory book list without cover thumbnails, shelf locations, branch assignments, or multi-field search.
- `src/desk.ts` — renders the desk HTML and script with a static catalog table showing only Title, Author, Available count, and actions, without search input, cover images, branch breakdown, or transfer controls.
- `src/holds.ts` — manages title waitlist holds with a 7-day pickup deadline, but operates without branch awareness or inter-branch transfer records.
- `src/http.ts` — handles HTTP routes for loans, holds, reservations, and member accounts, but does not provide branch preferences, catalog search query handling, or transfer lifecycle endpoints.
- `src/loans.ts` — computes availability and validates checkout based purely on active loans and title holds, without branch inventory constraints or transfer reservation locks.
- `src/members.ts` — manages member accounts, authentication, and file persistence in JSON, but does not store or retrieve a patron's home branch or catalog branch filter settings.
- `src/reservations.ts` — manages FIFO reservations for checked-out books without branch inventory or inter-branch transfer routing.
- `src/types.ts` — defines Book, Member, MemberAccount, Loan, Hold, and Reservation data structures, lacking Branch, Transfer, and branch inventory models.

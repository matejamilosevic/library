# Tests

- Work item: LIB-29 (6e46fa63-04e2-4f50-a7eb-3860c240d6c6)
- Category: tests
- Version: 77936441-7f90-4f8c-9f75-6ae3fa8b85a3
- Approval status: approved
- Approved at: 2026-12-16T16:09:32.589Z
- Approved by: Mateja Milosevic (a60f8343-5bb4-43b1-b676-35b91cf79f72)
- Evaluation time: 2026-12-16T16:11:24.471Z
- Source: https://staging.codemerlin.ai/work-items/6e46fa63-04e2-4f50-a7eb-3860c240d6c6?tab=tests

```json
[
  {
    "order": 1,
    "title": "Search catalog by title, author, and dashed or undashed ISBN before sign-in",
    "steps": [
      "Given the catalog is accessible without authentication",
      "When a patron searches for title substring \"Odyssey\"",
      "Then the catalog displays \"The Odyssey\"",
      "When a patron searches for author substring \"Austen\"",
      "Then the catalog displays \"Pride and Prejudice\"",
      "When a patron searches for ISBN with dashes \"978-0-14-044913-6\"",
      "Then the catalog displays \"The Odyssey\"",
      "When a patron searches for ISBN without dashes \"9780140449136\"",
      "Then the catalog displays \"The Odyssey\""
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-001"],
    "fr_anchors": ["FR-001", "FR-004", "SC-001"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-1, b-2",
    "validation_type": "unit",
    "scenario_category": "happy"
  },
  {
    "order": 2,
    "title": "Clear search displays full catalog and unmatched query renders Nothing matched",
    "steps": [
      "Given the catalog is displayed with an active filter",
      "When the search query is empty or cleared",
      "Then all titles in the seeded catalog are returned",
      "When a search query matches zero titles such as \"NonexistentTitleQuery99\"",
      "Then the catalog renders an empty table body and the exact text \"Nothing matched.\""
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-002", "AC-003"],
    "fr_anchors": ["FR-002", "FR-003", "SC-001"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-1, b-2, b-3, b-4",
    "validation_type": "integration",
    "scenario_category": "alt"
  },
  {
    "order": 3,
    "title": "Catalog rows display cover thumbnail or placeholder, shelf location, and branch counts",
    "steps": [
      "Given catalog titles with and without cover thumbnail URLs",
      "When catalog rows are rendered in `src/desk.ts` or returned via `GET /books`",
      "Then each title row includes a shelf location and per-branch counts formatted as \"{total} books, {free} free\"",
      "And a title with a cover URL renders a cover thumbnail element",
      "And a title without a cover URL renders a plain placeholder element"
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-004"],
    "fr_anchors": ["FR-005", "SC-002"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-1, b-2",
    "validation_type": "integration",
    "scenario_category": "happy"
  },
  {
    "order": 4,
    "title": "Authenticated patron saves home branch and preference persists across sessions",
    "steps": [
      "Given an authenticated patron session for \"m-1\"",
      "When the patron sends `PATCH /members/m-1/preferences` with `homeBranch: \"North\"`",
      "Then the response status is 200 with updated account profile containing `homeBranch: \"North\"`",
      "When the patron signs out and signs back in",
      "Then the account profile still retains `homeBranch: \"North\"` loaded from account storage"
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-005"],
    "fr_anchors": ["FR-006", "SC-003"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "m-1",
    "validation_type": "integration",
    "scenario_category": "happy"
  },
  {
    "order": 5,
    "title": "Patron toggles catalog view between home branch and every branch",
    "steps": [
      "Given an authenticated patron with saved home branch \"North\"",
      "When the patron sets `catalogBranchFilter` to \"home\" via `PATCH /members/m-1/preferences`",
      "Then `GET /books?branch=North` filters availability to only the \"North\" branch copies",
      "When the patron updates `catalogBranchFilter` to \"all\"",
      "Then `GET /books` displays copy breakdowns for every library branch"
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-006"],
    "fr_anchors": ["FR-007", "SC-003"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "m-1",
    "validation_type": "integration",
    "scenario_category": "happy"
  },
  {
    "order": 6,
    "title": "Request transfer when home branch has zero free copies and another branch has stock",
    "steps": [
      "Given patron \"m-1\" has home branch \"Central\"",
      "And book \"b-2\" has 0 free copies at \"Central\" and 1 free copy at \"North\"",
      "When the patron posts `POST /transfers` with `bookId: \"b-2\"` and `memberId: \"m-1\"`",
      "Then the response status is 201 Created with transfer status \"Requested\"",
      "And the transfer records sourceBranch \"North\" and destinationBranch \"Central\""
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-007"],
    "fr_anchors": ["FR-008", "FR-009", "SC-004", "SC-005"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-2, m-1",
    "validation_type": "unit",
    "scenario_category": "happy"
  },
  {
    "order": 7,
    "title": "Reject transfer request when home branch has free copies or no external branch has stock",
    "steps": [
      "Given patron \"m-1\" has home branch \"Central\"",
      "And book \"b-1\" has 2 free copies at \"Central\"",
      "When the patron attempts `POST /transfers` for \"b-1\"",
      "Then the request is rejected with status 409 and error code \"home_branch_has_copies\"",
      "Given book \"b-4\" has all copies checked out across all branches",
      "When the patron attempts `POST /transfers` for \"b-4\"",
      "Then the request is rejected with status 409 and error code \"no_transferable_copies\""
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-007"],
    "fr_anchors": ["FR-008", "SC-004"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-1, b-4, m-1",
    "validation_type": "integration",
    "scenario_category": "error"
  },
  {
    "order": 8,
    "title": "Transfer status transitions through Requested, In transit, and Ready at branch",
    "steps": [
      "Given a transfer record in status \"Requested\" for destination branch \"Central\"",
      "When dispatch is triggered via `POST /transfers/:id/dispatch`",
      "Then the transfer status updates to \"In transit\"",
      "When delivery is received via `POST /transfers/:id/receive`",
      "Then the transfer status updates to exact label \"Ready at Central\"",
      "And a 7-day pickup deadline `expiresAt` is set"
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-008", "AC-009"],
    "fr_anchors": ["FR-009", "FR-010", "SC-005"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-2, m-1",
    "validation_type": "integration",
    "scenario_category": "happy"
  },
  {
    "order": 9,
    "title": "Held transfer copy expires after 7 days and returns to source branch",
    "steps": [
      "Given a transfer in status \"Ready at Central\" with 7-day pickup deadline",
      "When 7 calendar days elapse without checkout",
      "And transfer expiration processing runs",
      "Then the transfer status transitions to returned/expired",
      "And the reserved copy availability is restored to source branch \"North\""
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-010"],
    "fr_anchors": ["FR-010", "SC-005"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-2, m-1",
    "validation_type": "unit",
    "scenario_category": "edge"
  },
  {
    "order": 10,
    "title": "Second patron checkout is rejected while copy is in transit or held under transfer",
    "steps": [
      "Given a transfer of book \"b-2\" requested by and ready for patron \"m-1\"",
      "When patron \"m-2\" attempts `POST /loans` for book \"b-2\"",
      "Then the checkout is rejected with status 409 and error code \"copy_held_for_other_member\"",
      "When patron \"m-1\" submits `POST /loans` for book \"b-2\"",
      "Then the checkout succeeds with status 201 Created and the transfer is marked fulfilled"
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-011"],
    "fr_anchors": ["FR-011", "SC-005"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-2, m-1, m-2",
    "validation_type": "unit",
    "scenario_category": "edge"
  },
  {
    "order": 11,
    "title": "Staff cancels pending transfer in Requested state releasing source inventory",
    "steps": [
      "Given an active transfer in state \"Requested\"",
      "When authenticated staff member \"m-staff\" sends `POST /transfers/:id/cancel`",
      "Then the transfer status becomes \"cancelled\"",
      "And the source branch free copy count is released back to available inventory"
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-012"],
    "fr_anchors": ["FR-012", "SC-006"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "m-staff, b-2",
    "validation_type": "integration",
    "scenario_category": "happy"
  },
  {
    "order": 12,
    "title": "Reject staff cancellation when transfer has advanced past Requested state",
    "steps": [
      "Given a transfer that has advanced to \"In transit\" or \"Ready at Central\"",
      "When staff member \"m-staff\" sends `POST /transfers/:id/cancel`",
      "Then the request is rejected with status 409 and error code \"transfer_already_in_transit\""
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-013"],
    "fr_anchors": ["FR-012", "SC-006"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "m-staff, b-2",
    "validation_type": "integration",
    "scenario_category": "edge"
  },
  {
    "order": 13,
    "title": "Reject unauthorized or non-staff cancellation attempts",
    "steps": [
      "Given an active transfer in state \"Requested\"",
      "When an unauthenticated request is sent to `POST /transfers/:id/cancel`",
      "Then the response status is 401 with error code \"unauthorized\"",
      "When authenticated patron \"m-1\" (role \"patron\") sends `POST /transfers/:id/cancel`",
      "Then the response status is 403 with error code \"forbidden\""
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-012"],
    "fr_anchors": ["FR-012"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "m-1, b-2",
    "validation_type": "integration",
    "scenario_category": "auth_403"
  },
  {
    "order": 14,
    "title": "End-to-end multi-branch search, preference scoping, transfer lifecycle, and pickup journey",
    "steps": [
      "Given patron \"m-1\" signs in and sets home branch to \"Central\"",
      "And searches catalog for \"Pride and Prejudice\" seeing 0 free at \"Central\" and 1 free at \"North\"",
      "When patron \"m-1\" requests an inter-branch transfer",
      "Then transfer is created in \"Requested\" state",
      "When staff dispatches and destination receives the book",
      "Then status displays \"Ready at Central\"",
      "And a second patron attempting checkout is rejected with status 409",
      "When patron \"m-1\" checks out the book",
      "Then a 60-day loan is issued and the transfer lifecycle completes"
    ],
    "repo_keys": ["matejamilosevic/library"],
    "ac_anchors": ["AC-001", "AC-004", "AC-005", "AC-006", "AC-007", "AC-008", "AC-009", "AC-011"],
    "fr_anchors": ["FR-001", "FR-005", "FR-006", "FR-007", "FR-008", "FR-009", "FR-010", "FR-011", "SC-001", "SC-002", "SC-003", "SC-005"],
    "harness_class": "in_repo",
    "home_repo_key": "matejamilosevic/library",
    "test_data_ref": "b-2, m-1, m-2",
    "validation_type": "e2e",
    "scenario_category": "e2e_chain"
  }
]
```

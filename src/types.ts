export type BookId = string;
export type MemberId = string;
export type LoanId = string;
export type HoldId = string;
export type NotificationId = string;
export type ReservationId = string;
export type TransferId = string;

export type ReservationStatus = 'pending' | 'held' | 'fulfilled' | 'cancelled';

export type BranchInventory = {
  branch: string;
  totalCopies: number;
  freeCopies: number;
};

export type Book = {
  id: BookId;
  isbn: string;
  title: string;
  author: string;
  copies: number;
  availableCopies?: number;
  coverThumbnail?: string | null;
  shelfLocation: string;
  branches: BranchInventory[];
};

export type Member = {
  id: MemberId;
  name: string;
  email: string;
};

export type SignupCredentials = {
  username: string;
  password: string;
};

export type MemberRole = 'patron' | 'staff';
export type CatalogBranchFilter = 'home' | 'all';

export type MemberAccount = {
  id: string;
  username: string;
  passwordHash: string;
  createdAt: string;
  role?: MemberRole;
  homeBranch?: string;
  catalogBranchFilter?: CatalogBranchFilter;
};

export type MemberPreferences = Pick<MemberAccount, 'homeBranch' | 'catalogBranchFilter'>;

export type MemberAccountPublic = Pick<
  MemberAccount,
  'id' | 'username' | 'createdAt' | 'role' | 'homeBranch' | 'catalogBranchFilter'
>;

export type SignInCredentials = {
  username: string;
  password: string;
};

export type SessionToken = string;

export type Session = {
  token: SessionToken;
  accountId: string;
  username: string;
  createdAt: string;
  expiresAt: string;
};

export type RateLimitEntry = {
  timestamps: number[];
};

export type Loan = {
  id: LoanId;
  bookId: BookId;
  memberId: MemberId;
  /** Branch that owns the borrowed copy. A return puts it back on that branch's shelf. */
  branch: string;
  checkedOutAt: string;
  dueAt: string;
  returnedAt: string | null;
};

export type HoldStatus = 'waiting' | 'notified' | 'fulfilled' | 'expired' | 'cancelled';

export type Hold = {
  id: HoldId;
  bookId: BookId;
  memberId: MemberId;
  status: HoldStatus;
  createdAt: string;
  notifiedAt: string | null;
  expiresAt: string | null;
  sequenceRank: number;
  /** Branch that owns the copy set aside for this hold, or null while it waits in line. */
  branch: string | null;
};

export type LoanReminderThreshold = 10 | 5 | 3 | 1;

export type HoldNotification = {
  id: NotificationId;
  memberId: MemberId;
  holdId: HoldId;
  bookId: BookId;
  createdAt: string;
  expiresAt: string;
  message: string;
  kind?: 'hold';
};

export type LoanReminderNotification = {
  id: NotificationId;
  memberId: MemberId;
  loanId: LoanId;
  bookId: BookId;
  dueAt: string;
  thresholdDays: LoanReminderThreshold;
  createdAt: string;
  message: string;
  kind: 'loan_reminder';
};

export type Notification = HoldNotification | LoanReminderNotification;

export type Reservation = {
  id: ReservationId;
  bookId: BookId;
  memberId: MemberId;
  createdAt: string;
  status: ReservationStatus;
  /** Branch that owns the copy set aside for this reservation, or null while it is pending. */
  branch: string | null;
};

export type TransferStatus =
  | 'Requested'
  | 'In transit'
  | `Ready at ${string}`
  | 'fulfilled'
  | 'returned/expired'
  | 'cancelled';

export type Transfer = {
  id: TransferId;
  bookId: BookId;
  memberId: MemberId;
  sourceBranch: string;
  destinationBranch: string;
  status: TransferStatus;
  createdAt: string;
  dispatchedAt: string | null;
  readyAt: string | null;
  /** Last calendar day the member can pick the copy up. */
  expiresAt: string | null;
  cancelledAt: string | null;
  fulfilledAt: string | null;
};

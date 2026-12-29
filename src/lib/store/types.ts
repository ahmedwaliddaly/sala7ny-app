import type { Back, EmailLink } from '../link';
import type {
  AdminReview, BookingCustomer, BookingFull, BookingStatus, CapacityBlock, CapacityWindow, Car, Center, CenterForm, CenterNumbers, CenterPlan, CenterStatus, DaySpots,
  CompleteInput, FoundCustomer, NewBooking, NewPayment, Payment, PackagePrice, PackageWithPrices, Profile, PublicCenter, PublicReview, ServicePackage, ServiceRecord, Support, Win,
} from '../types';

export interface Persona { id: string; label: string; label_ar: string; detail: string; detail_ar: string; role: Profile['role'] }

export interface SignUpInput { email: string; password: string; full_name: string; phone: string; role: 'customer' | 'center' }

/** Who is signed in now. */
export interface SignedIn { email: string; role: Profile['role'] }

/** Who else can sign a customer in. Apple would be a second name here, with a button in ProviderButton.tsx. */
export type Provider = 'google';
/** What came of a visit to Google. first: this account was made just now. */
export type Return = { why: 'in'; first: boolean; problem?: Error } | { why: 'delete'; problem?: Error };

/** Everything the UI needs. Two implementations: Supabase (real) and Local (demo, in the browser). */
export interface Store {
  mode: 'supabase' | 'demo';

  // Session
  currentUser(): Promise<Profile | null>;
  /** Live only. Whose data is shown: the area of the page and the user in it. Changes the moment somebody signs in or out. */
  who?(): string;
  /** On the website: who is signed in on the other side, center or admin, while nobody is on this one. */
  signedInElsewhere?(): Promise<Profile | null>;
  signIn(email: string, password: string): Promise<void>;
  signUp(input: SignUpInput): Promise<void>;
  /** Ends the sign-in of this area on this device, at once. told (live only): whether the server could be told too. */
  signOut(): Promise<void | { told: Promise<boolean> }>;
  // Account. Where these are missing it is the demo: it sends no emails, has no real passwords and knows one device.
  /** Sends the email with the confirmation link again. */
  resendConfirm?(email: string): Promise<void>;
  /** The same answer whether the email has an account or not. */
  sendReset?(email: string): Promise<void>;
  /** The emails that are signed in on this device, in this product. */
  signedInHere?(): string[];
  /** Uses a link of ours. confirm: signs in. reset: nobody is signed in until setNewPassword(). */
  openLink?(link: EmailLink): Promise<Pick<SignedIn, 'email'> & Partial<SignedIn> & { /** An admin with two steps: the code is needed too. */ needsCode?: boolean }>;
  /** After a reset link. Signs in, and ends every other session of the account. */
  setNewPassword?(password: string, code?: string): Promise<SignedIn & { others: boolean }>;
  /** The page of the reset link is closed. */
  closeReset?(): void;
  /** others: whether the other devices could be signed out. */
  changePassword?(current: string, next: string): Promise<{ others: boolean }>;
  signOutEverywhere?(): Promise<void>;
  // The second step of an admin: 6 digits from an app on the phone. Live only.
  /** What is missing before the database shows anything to this admin. setup: no phone is set up yet. */
  secondStep?(): Promise<'done' | 'code' | 'setup'>;
  /** Starts the setup, or starts it again. picture: a QR code. secret: the same as text. */
  startSecondStep?(): Promise<{ id: string; picture: string; secret: string }>;
  /** setup: the id of the setup that this finishes. Without it: the phone that is set up already. */
  finishSecondStep?(code: string, setup?: string): Promise<void>;
  /** For customers. The password was typed again just now, or null: this person continued with Google again just now. Everything or nothing. */
  deleteAccount(password: string | null): Promise<void>;
  // Google. Only live, only in the customer app, and only when the setting is on. The demo has none of these, so it shows no button.
  providers?: Provider[];
  /** Leaves this page. delete: only to show again who it is, before deleting the account. */
  startWith?(provider: Provider, why: Return['why']): Promise<void>;
  /** After coming back. Null: nothing came back that this browser asked for. */
  finishWith?(back?: Back | null): Promise<Return | null>;
  /** This person continued with Google again a moment ago, with the same account. */
  shownAgain?(): boolean;
  /** The page that asked is gone, so what it had is gone too. */
  closeShown?(): void;
  personas(): Persona[];
  signInAs(personaId: string): Promise<void>;
  updateProfile(patch: Partial<Pick<Profile, 'full_name' | 'phone'>>): Promise<void>;
  /** Live only. The language of our emails. */
  saveLanguage?(lang: 'en' | 'ar'): Promise<void>;
  resetDemo(): Promise<void>;
  /** Demo only. Changes each time the demo data starts again, never on ordinary updates. */
  demoId?(): string | undefined;

  // Centers
  listCenters(filter?: { brandId?: number; area?: string }): Promise<PublicCenter[]>;
  getCenter(id: string): Promise<PublicCenter | null>;
  myCenter(): Promise<Center | null>;
  /** All or nothing: the center, its brands and, for a new one, its spots. */
  saveCenter(c: CenterForm): Promise<PublicCenter>;
  centerReviews(centerId: string): Promise<PublicReview[]>;

  /** The numbers of our support, for everyone. */
  support(): Promise<Support>;
  /** For the owner of the center and the admin. The newest period first, with the voided ones. */
  payments(centerId: string): Promise<Payment[]>;

  // Packages and prices
  /** Without deleted services, unless withArchived: only the center's own booking page needs those. */
  listPackages(centerId: string, withArchived?: boolean): Promise<PackageWithPrices[]>;
  savePackage(p: Partial<ServicePackage> & { center_id: string; name: string }): Promise<ServicePackage>;
  deletePackage(id: string): Promise<void>;
  savePrice(p: Omit<PackagePrice, 'updated_at'>): Promise<void>;
  deletePrice(packageId: string, modelId: number): Promise<void>;

  // Capacity
  listWindows(centerId: string): Promise<CapacityWindow[]>;
  saveWindow(w: CapacityWindow): Promise<void>;
  /** Every day from the first to the last, 31 at most: open bookings, suggested times and blocks hold a spot. exceptId: the booking being moved, so it doesn't count itself. */
  freeSpots(centerId: string, from: string, to: string, exceptId?: string): Promise<Record<string, DaySpots>>;
  listBlocks(centerId: string, from: string, to: string): Promise<CapacityBlock[]>;
  addBlock(b: Omit<CapacityBlock, 'id'>): Promise<void>;
  removeBlock(id: string): Promise<void>;

  // Cars and history
  myCars(): Promise<Car[]>;
  saveCar(c: Partial<Car> & { car_model_id: number; year: number }): Promise<Car>;
  deleteCar(id: string): Promise<void>;
  carRecords(carIds: string[]): Promise<ServiceRecord[]>;
  addManualRecord(r: Omit<ServiceRecord, 'id' | 'verified' | 'booking_id' | 'center_id' | 'center_name' | 'center_name_ar'>): Promise<void>;

  // Bookings (customer)
  createBooking(b: NewBooking): Promise<string>;
  myBookings(): Promise<BookingFull[]>;
  getBooking(id: string): Promise<BookingFull | null>;
  cancelBooking(id: string, reason?: string): Promise<void>;
  confirmAttendance(id: string): Promise<void>;
  acceptProposal(id: string): Promise<void>;
  decideExtra(extraId: string, approve: boolean): Promise<void>;
  addReview(bookingId: string, rating: number, comment?: string): Promise<void>;

  // Bookings (center)
  /** The visits from the first to the last day. Never all of them: a center can have thousands. */
  centerBookings(centerId: string, from: string, to: string): Promise<BookingFull[]>;
  /** Requests that wait, confirmed visits and cars in the workshop, whatever their day. */
  centerOpenBookings(centerId: string): Promise<BookingFull[]>;
  centerNumbers(centerId: string): Promise<CenterNumbers>;
  centerRespond(id: string, action: 'accept' | 'reject' | 'propose', day?: string, win?: Win, note?: string): Promise<void>;
  advanceBooking(id: string, status: Extract<BookingStatus, 'arrived' | 'in_progress' | 'no_show'>, note?: string): Promise<void>;
  requestExtra(bookingId: string, description: string, price: number): Promise<void>;
  completeBooking(id: string, input: CompleteInput): Promise<void>;
  /** Only customers whose details the center may see: at least one open, completed or missed visit. */
  centerCustomers(centerId: string): Promise<(BookingCustomer & { id: string; visits: number; spent: number; last_visit: string | null })[]>;

  // Admin
  allCenters(): Promise<Center[]>;
  /** Rejecting and suspending need a reason. */
  setCenterStatus(id: string, status: CenterStatus, reason?: string): Promise<void>;
  /** For good, with everything about its owner. name: typed, to be sure. The admin typed the own password again just now, and in live mode the 6 digits too. */
  closeCenter(id: string, name: string, password: string, code?: string): Promise<void>;
  /** Confirmed visits that a suspended center cannot carry out, or visits that ended because the center closed, with the customers to call. */
  blockedVisits(centerId: string): Promise<BookingFull[]>;
  /** By the whole mobile number only. */
  findCustomer(mobile: string): Promise<FoundCustomer[]>;
  clearNoShows(customerId: string, reason: string): Promise<void>;
  /** With the hidden ones. */
  allReviews(centerId: string): Promise<AdminReview[]>;
  /** Hiding needs a reason. */
  hideReview(id: string, hidden: boolean, reason?: string): Promise<void>;
  recordPayment(p: NewPayment): Promise<void>;
  /** The payment stays in the list. */
  voidPayment(id: string, reason: string): Promise<void>;
  /** Payments that are recorded stay as they are. */
  setPlan(centerId: string, plan: CenterPlan, fee: number, reason: string): Promise<void>;
  /** An empty number is removed. */
  setSupport(s: { whatsapp: string; phone: string }): Promise<void>;
  platformStats(): Promise<{ centers: number; customers: number; bookings: number; completed: number; noShows: number }>;
  /** Live only: the emails that wait, and the ones of the last 7 days that never left. */
  messages?(): Promise<{ waiting: number; oldest: string | null; not_sent: number; last_sent: string | null }>;
}

import type {
  BookingFull, BookingStatus, Capacity, CapacityBlock, CapacityWindow, Car, Center, CenterStatus,
  CompleteInput, NewBooking, PackagePrice, PackageWithPrices, Profile, Review, ServicePackage, ServiceRecord, Win,
} from '../types';

export interface Persona { id: string; label: string; detail: string; role: Profile['role'] }

export interface SignUpInput { email: string; password: string; full_name: string; phone: string; role: 'customer' | 'center' }

/** Everything the UI needs. Two implementations: Supabase (real) and Local (demo, in the browser). */
export interface Store {
  mode: 'supabase' | 'demo';

  // Session
  currentUser(): Promise<Profile | null>;
  signIn(email: string, password: string): Promise<void>;
  signUp(input: SignUpInput): Promise<void>;
  signOut(): Promise<void>;
  personas(): Persona[];
  signInAs(personaId: string): Promise<void>;
  updateProfile(patch: Partial<Pick<Profile, 'full_name' | 'phone'>>): Promise<void>;
  resetDemo(): Promise<void>;

  // Centers
  listCenters(filter?: { brandId?: number; area?: string }): Promise<Center[]>;
  getCenter(id: string): Promise<Center | null>;
  myCenter(): Promise<Center | null>;
  saveCenter(c: Partial<Center> & { name: string; area: string; address: string; phone: string }): Promise<Center>;
  setCenterBrands(centerId: string, brandIds: number[]): Promise<void>;
  centerReviews(centerId: string): Promise<Review[]>;

  // Packages and prices
  listPackages(centerId: string): Promise<PackageWithPrices[]>;
  savePackage(p: Partial<ServicePackage> & { center_id: string; name: string }): Promise<ServicePackage>;
  deletePackage(id: string): Promise<void>;
  savePrice(p: Omit<PackagePrice, 'updated_at'>): Promise<void>;
  deletePrice(packageId: string, modelId: number): Promise<void>;

  // Capacity
  listWindows(centerId: string): Promise<CapacityWindow[]>;
  saveWindow(w: CapacityWindow): Promise<void>;
  capacity(centerId: string, day: string, win: Win): Promise<Capacity>;
  listBlocks(centerId: string, from: string, to: string): Promise<CapacityBlock[]>;
  addBlock(b: Omit<CapacityBlock, 'id'>): Promise<void>;
  removeBlock(id: string): Promise<void>;

  // Cars and history
  myCars(): Promise<Car[]>;
  saveCar(c: Partial<Car> & { car_model_id: number; year: number }): Promise<Car>;
  deleteCar(id: string): Promise<void>;
  carRecords(carIds: string[]): Promise<ServiceRecord[]>;
  addManualRecord(r: Omit<ServiceRecord, 'id' | 'verified' | 'booking_id' | 'center_id'>): Promise<void>;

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
  centerBookings(centerId: string, from?: string, to?: string): Promise<BookingFull[]>;
  centerRespond(id: string, action: 'accept' | 'reject' | 'propose', day?: string, win?: Win, note?: string): Promise<void>;
  advanceBooking(id: string, status: Extract<BookingStatus, 'arrived' | 'in_progress' | 'no_show'>, note?: string): Promise<void>;
  requestExtra(bookingId: string, description: string, price: number): Promise<void>;
  completeBooking(id: string, input: CompleteInput): Promise<void>;
  centerCustomers(centerId: string): Promise<(Profile & { visits: number; spent: number; last_visit: string | null })[]>;

  // Admin
  allCenters(): Promise<Center[]>;
  setCenterStatus(id: string, status: CenterStatus): Promise<void>;
  platformStats(): Promise<{ centers: number; customers: number; bookings: number; completed: number; noShows: number }>;
}

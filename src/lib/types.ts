export type Role = 'customer' | 'center' | 'admin';
export type Win = 'morning' | 'afternoon' | 'dropoff';
export type BookingStatus =
  | 'requested' | 'confirmed' | 'rejected' | 'expired'
  | 'arrived' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';
export type CenterStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type CenterPlan = 'trial' | 'pro' | 'free';
export type PackageKind = 'scheduled' | 'oil' | 'brakes' | 'filters' | 'diagnostic' | 'other';
export type ExtraStatus = 'pending' | 'approved' | 'declined';

export const ACTIVE_STATUSES: BookingStatus[] = ['requested', 'confirmed', 'arrived', 'in_progress'];

export interface Brand { id: number; name: string; name_ar: string; group: string }
export interface CarModel { id: number; brand: number; name: string; engine: string; from: number; to: number }

export interface Profile {
  id: string;
  full_name: string;
  phone: string | null;
  role: Role;
  no_show_count: number;
  last_no_show_at?: string | null;
  /** A former customer: the visits stay, the person is gone. */
  deleted_at?: string | null;
  email?: string;
  /** Live only: the language of our emails. The app keeps it the same as its own. */
  lang?: 'en' | 'ar';
  /** Live only: this person signs in with Google. */
  no_password?: boolean;
}

export interface Center {
  id: string;
  owner_id: string;
  name: string;
  name_ar: string | null;
  area: string;
  address: string;
  address_ar?: string | null;
  lat: number | null;
  lng: number | null;
  phone: string;
  whatsapp: string | null;
  opens_at: string;     // 'HH:MM'
  closes_at: string;
  closed_days: number[]; // 0 = Sunday
  response_hours: number;
  status: CenterStatus;
  plan: CenterPlan;
  /** The last free day. Null until the first approval, when the trial starts. */
  trial_ends_on: string | null;
  monthly_fee_egp: number;
  /** Worked out from the payments that are not voided, never saved. Null: nothing was paid. */
  paid_until: string | null;
  rating_avg: number;
  rating_count: number;
  brand_ids: number[];
  created_at: string;
  /** Closed for good by an admin. The status stays as it was. Its phone, WhatsApp and address are empty for everyone but the admin. */
  closed_at?: string | null;
  /** Why it is rejected or suspended. Only its owner and the admin may see it. */
  status_reason?: string | null;
}
/** What a center owes us. Only its owner and the admin may see it. */
export type CenterBilling = Pick<Center, 'plan' | 'trial_ends_on' | 'monthly_fee_egp' | 'paid_until'>;
export type PublicCenter = Omit<Center, keyof CenterBilling | 'status_reason'>;
/** The whole form of the center page, saved at once. Without an id it is a new center. */
export type CenterForm = Pick<Center, 'name' | 'name_ar' | 'area' | 'address' | 'lat' | 'lng' | 'phone' | 'whatsapp' | 'opens_at' | 'closes_at' | 'closed_days' | 'response_hours' | 'brand_ids'> & { id?: string };
/** Counted by the store, so no page has to load every booking. */
export interface CenterNumbers { work: number; booked: number; completed: number; revenue: number; customers: number; repeat_customers: number; no_shows: number; extras: number }

export type PaymentMethod = 'cash' | 'instapay' | 'bank_transfer' | 'wallet' | 'other';
/** What a center paid us outside the app. Never edited or deleted, only voided. */
export interface Payment {
  id: string; center_id: string; amount_egp: number; paid_on: string; covers_from: string; covers_to: string; method: PaymentMethod; reference: string | null;
  /** Null for the center: only our team reads it. */
  note: string | null;
  created_at: string; voided_at: string | null;
  /** Null for the center, as the note. */
  void_reason: string | null;
}
/** id: made by the form, so that sending it twice is one payment. */
export type NewPayment = Pick<Payment, 'id' | 'center_id' | 'amount_egp' | 'paid_on' | 'covers_from' | 'covers_to' | 'method' | 'reference' | 'note'>;

export interface ServicePackage {
  id: string;
  center_id: string;
  name: string;
  name_ar: string | null;
  kind: PackageKind;
  description: string | null;
  description_ar?: string | null;
  duration_min: number;
  active: boolean;
  /** Deleted by the center. Kept for the bookings that already have it. */
  archived_at?: string | null;
}

export interface PackagePrice {
  package_id: string;
  car_model_id: number;
  price_egp: number;
  includes: string | null;
  includes_ar?: string | null;
  interval_km: number | null;
  interval_days: number | null;
  updated_at: string;
}

export interface PackageWithPrices extends ServicePackage { prices: PackagePrice[] }

export interface CapacityWindow { center_id: string; weekday: number; win: Win; slots: number }
export interface CapacityBlock { id: string; center_id: string; day: string; win: Win | null; slots: number; reason: string | null }
export interface Capacity { total: number; used: number; free: number }
/** Free spots for each day of a range, with every window. */
export type DaySpots = Record<Win, Capacity>;

export interface Car {
  id: string;
  owner_id: string;
  car_model_id: number;
  year: number;
  plate: string | null;
  current_mileage: number;
  nickname: string | null;
  /** Removed by its owner. Its bookings and stamps stay. */
  archived_at?: string | null;
}

export interface BookingEvent { id: string; booking_id: string; status: BookingStatus; note: string | null; actor: Role; created_at: string }
export interface ExtraWork { id: string; booking_id: string; description: string; price_egp: number; status: ExtraStatus; created_at: string; decided_at: string | null }

export interface Booking {
  id: string;
  customer_id: string;
  car_id: string;
  center_id: string;
  package_id: string;
  day: string;
  win: Win;
  status: BookingStatus;
  quoted_price_egp: number;
  final_price_egp: number | null;
  customer_notes: string | null;
  center_note: string | null;
  proposed_day: string | null;
  proposed_win: Win | null;
  /** The end of the visit, with the hours the center had when it was agreed. New hours never change it. */
  ends_at: string;
  /** The same for the suggested time. */
  proposed_ends_at: string | null;
  confirmed_at: string | null;
  /** center: it accepted the request. customer: accepted the time that the center suggested. */
  confirmed_by: Role | null;
  expires_at: string | null;
  customer_confirmed: boolean;
  mileage_at_service: number | null;
  /** Missing on older demo data. */
  completed_at?: string | null;
  /** The service as it was called when it was booked. Missing on older bookings: use serviceName() in logic.ts. */
  service_name?: string | null;
  service_name_ar?: string | null;
  created_at: string;
  updated_at: string;
}

/** All that a center gets of a customer and a car, from visit_details() in migration 08. */
export type BookingCustomer = Pick<Profile, 'full_name' | 'phone' | 'no_show_count'>;
export type BookingCar = Pick<Car, 'car_model_id' | 'year' | 'plate' | 'current_mileage'>;

export interface BookingFull extends Booking {
  events: BookingEvent[];
  extras: ExtraWork[];
  /** Null when it was removed, or hidden. */
  car: BookingCar | null;
  center: PublicCenter | null;
  pkg: ServicePackage | null;
  /** Only for the center and the admin. */
  customer: BookingCustomer | null;
  /** The customer and the car are not shown to this person (J6). */
  hidden: boolean;
  reviewed: boolean;
  /** Our team took the review off the center's page. */
  review_hidden: boolean;
}

export interface ServiceRecord {
  id: string;
  car_id: string;
  booking_id: string | null;
  center_id: string | null;
  title: string;
  title_ar?: string | null;
  /** The center as it was called on the day. Missing on older records: use recordCenter() in logic.ts. */
  center_name?: string | null;
  center_name_ar?: string | null;
  service_date: string;
  mileage: number | null;
  price_egp: number | null;
  next_service_date: string | null;
  next_service_km: number | null;
  verified: boolean;
  notes: string | null;
}

export interface Review { id: string; booking_id: string; center_id: string; customer_id: string; rating: number; comment: string | null; created_at: string; /** First name only, copied when it was written. */ reviewer_name?: string | null; /** Taken off the page and out of the rating by an admin. */ hidden_at?: string | null }
/** Without the account that wrote it and the booking it is for. */
export type PublicReview = Omit<Review, 'booking_id' | 'customer_id' | 'hidden_at'>;
export type AdminReview = PublicReview & Pick<Review, 'hidden_at'>;

/** Who changed what as an admin, when and why. target_id is a center, a customer, a review or a payment, and all zeros for the support number. */
export interface AdminAction { id: string; admin_id: string; action: `center_${CenterStatus | 'closed'}` | 'no_shows_cleared' | 'review_hidden' | 'review_shown' | 'payment_recorded' | 'payment_voided' | 'plan_changed' | 'support_changed'; target_id: string; note: string | null; created_at: string }
/** How to reach us. Null: none is set, and then no button offers it. */
export interface Support { whatsapp: string | null; phone: string | null }
export type FoundCustomer = Pick<Profile, 'id' | 'full_name' | 'phone' | 'no_show_count' | 'last_no_show_at'>;

export interface NewBooking { car_id: string; center_id: string; package_id: string; day: string; win: Win; notes?: string; /** The price the customer saw. The booking is refused if it changed. */ expected_price_egp: number }
export interface CompleteInput { final_price: number; mileage: number; next_date: string | null; next_km: number | null; note?: string; /** Set after the center confirms a reading below the car's last one. */ mileage_confirmed?: boolean }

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
  email?: string;
}

export interface Center {
  id: string;
  owner_id: string;
  name: string;
  name_ar: string | null;
  area: string;
  address: string;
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
  trial_ends_at: string; // ISO date
  monthly_fee_egp: number;
  rating_avg: number;
  rating_count: number;
  brand_ids: number[];
  created_at: string;
}

export interface ServicePackage {
  id: string;
  center_id: string;
  name: string;
  name_ar: string | null;
  kind: PackageKind;
  description: string | null;
  duration_min: number;
  active: boolean;
}

export interface PackagePrice {
  package_id: string;
  car_model_id: number;
  price_egp: number;
  includes: string | null;
  interval_km: number | null;
  interval_days: number | null;
  updated_at: string;
}

export interface PackageWithPrices extends ServicePackage { prices: PackagePrice[] }

export interface CapacityWindow { center_id: string; weekday: number; win: Win; slots: number }
export interface CapacityBlock { id: string; center_id: string; day: string; win: Win | null; slots: number; reason: string | null }
export interface Capacity { total: number; used: number; free: number }

export interface Car {
  id: string;
  owner_id: string;
  car_model_id: number;
  year: number;
  plate: string | null;
  current_mileage: number;
  nickname: string | null;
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
  expires_at: string | null;
  customer_confirmed: boolean;
  mileage_at_service: number | null;
  created_at: string;
  updated_at: string;
}

export interface BookingFull extends Booking {
  events: BookingEvent[];
  extras: ExtraWork[];
  car: Car | null;
  center: Center | null;
  pkg: ServicePackage | null;
  customer: Profile | null;
  reviewed: boolean;
}

export interface ServiceRecord {
  id: string;
  car_id: string;
  booking_id: string | null;
  center_id: string | null;
  title: string;
  service_date: string;
  mileage: number | null;
  price_egp: number | null;
  next_service_date: string | null;
  next_service_km: number | null;
  verified: boolean;
  notes: string | null;
}

export interface Review { id: string; booking_id: string; center_id: string; customer_id: string; rating: number; comment: string | null; created_at: string; customer_name?: string }

export interface NewBooking { car_id: string; center_id: string; package_id: string; day: string; win: Win; notes?: string }
export interface CompleteInput { final_price: number; mileage: number; next_date: string | null; next_km: number | null; note?: string; /** Set after the center confirms a reading below the car's last one. */ mileage_confirmed?: boolean }

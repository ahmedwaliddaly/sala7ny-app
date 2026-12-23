// Every message the stores, the SQL functions and the shared rules can raise, mapped to a translation in locales/common.ts.
// tests/unit/errors.test.ts fails when a message is missing here.
import type { I18nKey } from './i18n';

const KNOWN: Record<string, I18nKey> = {
  'Sign in first': 'err.signIn',
  'Not allowed': 'err.notAllowed',
  'Not your center': 'err.notAllowed',
  'Not your car': 'err.notAllowed',
  'Email or password is wrong': 'err.login',
  'An account with this email already exists': 'err.emailUsed',
  'User already registered': 'err.emailUsed',
  'Email not confirmed': 'err.emailConfirm',
  'Demo accounts are only available in demo mode': 'err.demoOnly',
  'Enter an Egyptian mobile number, like 010 1234 5678': 'err.phone',
  'Enter a name': 'err.name',
  'Enter what was done': 'err.recordTitle',
  'Pick at least one brand': 'err.brand',
  'Pick a model from the list': 'err.model',
  'Pick the model and year': 'err.modelYear',
  'Service not found': 'err.notFound',
  'Booking not found': 'err.notFound',
  'Request not found': 'err.notFound',
  'Center not found': 'err.notFound',
  'Booking details are missing': 'err.bookDetails',
  'Enter a price above 0': 'err.price',
  'This car has an open booking. Cancel it first': 'err.carBooked',
  'This car is not in your garage': 'err.carMissing',
  'This center is not taking bookings': 'err.centerOff',
  'This center does not service your car brand': 'err.centerBrand',
  'No price for this service on your car model yet': 'err.noPrice',
  'Pick a day and a time': 'err.pickTime',
  'Pick the new day and window': 'err.pickTime',
  'Pick today or a later day': 'err.pastDay',
  'That time has already started. Pick another time': 'err.started',
  'That window is full. Pick another time': 'err.full',
  'This car already has an open booking at that time': 'err.duplicate',
  'Booking is paused after 3 missed visits. Contact support to continue': 'err.paused',
  'This booking can no longer be cancelled': 'err.cancel',
  'Only confirmed bookings can be confirmed': 'err.confirm',
  'There is no new time to accept': 'err.noProposal',
  'This request was already answered': 'err.answered',
  'This request was already answered or expired': 'err.answeredExpired',
  'You can review a center after a completed visit': 'err.review',
  'Unknown action': 'err.unknown',
  'You can mark a no-show after the visit time has ended': 'err.noShow',
  'Booking not in service': 'err.notInService',
  'Describe the work and enter a price': 'err.extra',
  'Start the service before completing it': 'err.start',
  'Wait for the customer to answer the extra-work request': 'err.extraPending',
  'The final price is above the agreed total. Ask the customer to approve extra work first': 'err.priceHigh',
  'Enter the mileage': 'err.mileage',
  'This mileage is lower than the last reading. Confirm it is correct': 'err.mileageLow',
};

const PATTERNS: [RegExp, I18nKey][] = [
  [/^Cannot move a .+ booking to .+/, 'err.moved'],
  [/failed to fetch|networkerror|load failed|fetch failed/i, 'err.network'],
  [/rate limit|too many requests|for security purposes/i, 'err.tooMany'],
  [/^Password should/i, 'err.password'],
  [/invalid.*email|email.*invalid/i, 'err.email'],
];

/** The translation for a raw error. Unknown errors get a friendly message, and the original goes to the console. */
export function errorKey(message: string): I18nKey {
  const key = KNOWN[message] ?? PATTERNS.find(([re]) => re.test(message))?.[1];
  if (!key) console.warn('Unknown error:', message);
  return key ?? 'err.unknown';
}

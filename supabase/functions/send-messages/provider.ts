// The company that delivers our emails. None is chosen yet, so the list at the end is empty and nothing is sent: messages wait in the database.
// To add one: write a function of about 20 lines that makes a Provider, put it in the list, and set the secrets MAIL_PROVIDER, MAIL_KEY and MAIL_FROM.

export interface Email { to: string; subject: string; html: string; text: string }
/**
 * What happened to one email.
 * sent: the provider took it. That is not yet a proof that it reached the person.
 * refused: this address will never work. It is not tried again, so say it only when the provider clearly says it about the receiver.
 * later: this one did not work now. It is tried again, not before `wait` seconds if the provider asks for that.
 * down: the provider does not work at all now, says that we send too much, or does not accept our key, sender or domain. This one is tried again later, and the rest of the group waits too.
 * held: this try does not count. For what is our own fault, and for an answer that we do not know: the message waits as long as it is useful, instead of failing after five tries.
 */
export type Outcome = { result: 'sent' } | { result: 'refused' | 'later' | 'down'; code: string; wait?: number; held?: boolean };
export interface Provider {
  /**
   * Sends one email. No tracking of opened emails or pressed links: switch that off, here or in the account.
   * key: the same for every try of the same message. Pass it on if the provider knows idempotency keys. Then a second try after a lost answer is not a second email. Without that, a double email is possible.
   * stop: ends the request when it takes too long. An error or a stop counts as "down".
   * code: a short word such as "bad_address". Never put an address or the provider's own text into it.
   */
  send(email: Email, key: string, stop: AbortSignal): Promise<Outcome>;
}
export type MakeProvider = (settings: { key: string; from: string }) => Provider;

/** By the value of MAIL_PROVIDER. */
export const PROVIDERS: Record<string, MakeProvider> = {};

/**
 * For a provider that answers with the usual web statuses. Most of them do; check it in their documentation.
 * about: whom the answer is about, when the provider clearly says so: the receiver's address, or us (sender, domain, account). Leave it out when in doubt.
 * A 400 or 422 alone does not say it: with a wrong MAIL_FROM every email gets one, so it is never final.
 */
export function outcomeOf(status: number, retryAfter: string | null, about?: 'receiver' | 'us'): Outcome {
  const wait = retryAfter && /^\d{1,6}$/.test(retryAfter) ? Number(retryAfter) : undefined;
  if (status >= 200 && status < 300) return { result: 'sent' };
  if (status === 429) return { result: 'down', code: 'too_many', wait };
  if (status === 401 || status === 403) return { result: 'down', code: 'key_refused', wait, held: true }; // our key is wrong, not the address
  if (status >= 500) return { result: 'down', code: 'provider_error', wait };
  if (about === 'us') return { result: 'down', code: 'sender_refused', wait, held: true };
  if (about === 'receiver') return { result: 'refused', code: 'bad_address' };
  if (status === 400 || status === 422) return { result: 'later', code: 'not_accepted', wait, held: true };
  return { result: 'later', code: `status_${status}`, wait };
}

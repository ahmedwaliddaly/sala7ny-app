// A stand-in for the company that will deliver our emails. It can be slow, refuse, be down, or do the work and lose the answer.
import { outcomeOf, type Email, type Outcome, type Provider } from '../../supabase/functions/send-messages/provider.ts';

export type Mood = 'fine' | 'refuse' | 'slow' | 'many' | 'down' | 'lost' | 'crash' | 'sender' | 'puzzle' | 'key';
export class StandIn implements Provider {
  /** What a person would find in their mailbox. */
  box: (Email & { key: string })[] = []; asked: string[] = []; mood: Mood | ((to: string) => Mood) = 'fine'; wait = 600; during?: (email: Email) => Promise<unknown>;
  /** keys: it knows a key that it has seen before, and does not send that one again. */
  constructor(readonly keys = true) {}
  async send(email: Email, key: string, stop: AbortSignal): Promise<Outcome> {
    this.asked.push(key); const mood = typeof this.mood === 'function' ? this.mood(email.to) : this.mood;
    await this.during?.(email);
    if (mood === 'slow') { await new Promise((_, no) => stop.addEventListener('abort', () => no(new Error(`too slow for ${email.to}`)))); }
    if (mood === 'refuse') return { result: 'refused', code: 'bad_address' };
    if (mood === 'sender') return outcomeOf(422, null, 'us'); // it says that MAIL_FROM is not verified
    if (mood === 'puzzle') return outcomeOf(422, null); // it says something that we do not know
    if (mood === 'key') return outcomeOf(401, null);
    if (mood === 'many') return { result: 'down', code: 'too_many', wait: this.wait };
    if (mood === 'down') throw new Error(`no answer while sending to ${email.to}`);
    if (mood === 'crash') return { result: 'later', code: `Text with ${email.to}` };
    if (!this.keys || !this.box.some((m) => m.key === key)) this.box.push({ ...email, key });
    if (mood === 'lost') throw new Error('the answer got lost');
    return { result: 'sent' };
  }
}

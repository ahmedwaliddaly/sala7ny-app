import { useState } from 'react';
import { useI18n } from '../lib/i18n';
import { telLink, waLink } from '../lib/logic';
import { store, useQuery } from '../lib/store';
import { Icon } from './ui';

/** Next to every text that says to contact us. Nothing shows while no number is set, so nobody ever writes to a made-up one. */
export function ContactUs() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { data } = useQuery(() => store.support(), []);
  const chat = waLink(data?.whatsapp, t('support.hello')), call = telLink(data?.phone);
  const place = { justifySelf: 'start', alignSelf: 'flex-start' } as const;
  // The number is on the button, for a computer that can't call. It reads left to right in Arabic too.
  const calling = call && <a className="btn btn-line btn-sm" style={place} href={call}><Icon name="phone" size={18} />{t('support.call', { number: `\u2066${data!.phone}\u2069` })}</a>;
  const chatting = chat && <a className="btn btn-line btn-sm" style={place} href={chat} target="_blank" rel="noreferrer"><Icon name="chat" size={18} />{t(call ? 'support.whatsapp' : 'support.contact')}</a>;
  if (!calling || !chatting) return calling || chatting || null;
  return ( // a span, because it also stands inside a paragraph
    <span className="row" style={{ ...place, '--gap': '8px' } as React.CSSProperties}>
      <button type="button" className="btn btn-line btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chat" size={18} />{t('support.contact')}</button>
      {open && <>{calling}{chatting}</>}
    </span>
  );
}

import { useEffect } from 'react';

/** How many requests wait for the center. It stands in front of the title: "(2) Today | Sala7ny". */
let waiting = 0, rename = () => {};
export function setWaiting(n: number) { waiting = n; rename(); }

/**
 * Names the browser tab after the page's main heading, and moves the focus there when a new page or result opens,
 * so a screen reader says where it is. The heading can arrive after loading, so this watches for it.
 */
export function PageHeading() {
  useEffect(() => {
    const root = document.getElementById('root')!;
    let last: HTMLElement | null = null;
    const sync = () => {
      const h1 = root.querySelector('h1');
      const title = `${waiting ? `(${waiting}) ` : ''}${h1?.textContent ? `${h1.textContent.replace(/\u00a0/g, ' ')} | ` : ''}Sala7ny`;
      if (document.title !== title) document.title = title;
      if (!h1 || h1 === last) return;
      const first = !last;
      last = h1;
      // Not when the app opens, and never away from a field someone is typing in.
      if (first || (root.contains(document.activeElement) && document.activeElement!.matches('input, select, textarea'))) return;
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    };
    sync(); rename = sync;
    const watch = new MutationObserver(sync);
    watch.observe(root, { childList: true, subtree: true, characterData: true });
    return () => { rename = () => {}; watch.disconnect(); };
  }, []);
  return null;
}

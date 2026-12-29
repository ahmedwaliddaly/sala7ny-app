/**
 * Marks <html data-keyboard> while an on-screen keyboard is open and puts the height it covers in --kb.
 * Android shrinks the page itself (interactive-widget in app.html), so --kb stays 0 there. iPhones only shrink
 * the visual viewport. Without that API nothing is set: the tabs stay, and the main button stays above them.
 */
export function watchKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  let width = 0, tallest = 0;
  const update = () => {
    const height = vv.height * vv.scale; // the same while pinch-zoomed
    if (window.innerWidth !== width) { width = window.innerWidth; tallest = 0; }
    tallest = Math.max(tallest, height);
    const typing = !!document.activeElement?.matches('input, textarea');
    // A browser bar takes less than this; a keyboard takes more.
    const open = typing && tallest - height > 140;
    root.toggleAttribute('data-keyboard', open);
    root.style.setProperty('--kb', open && vv.scale < 1.05 ? `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px` : '0px');
  };
  vv.addEventListener('resize', () => {
    update();
    // The bars and dialogs just moved up, so the field being typed in may be under them now.
    if (root.hasAttribute('data-keyboard')) requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: 'nearest' }));
  });
  vv.addEventListener('scroll', update);
  document.addEventListener('focusin', update);
  document.addEventListener('focusout', () => setTimeout(update));
  update();
}

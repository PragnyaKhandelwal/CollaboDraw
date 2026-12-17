/**
 * spaNav.ts - intercepts plain internal <a href="/..."> clicks (from the original
 * markup) and turns them into client-side navigations so React Router handles the
 * route without a full page reload.
 */
export function installSpaNavigation() {
  if ((window as any).__cdSpaNavInstalled) return;
  (window as any).__cdSpaNavInstalled = true;

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = event.target as Element | null;
    const anchor = target && target.closest ? (target.closest('a[href]') as HTMLAnchorElement | null) : null;
    if (!anchor) return;
    if (anchor.target && anchor.target !== '_self') return;
    if (anchor.hasAttribute('download')) return;
    const href = anchor.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    if (/^https?:\/\//i.test(href)) {
      try {
        if (new URL(href).origin !== window.location.origin) return;
      } catch (_) {
        return;
      }
    }
    if (/^\/(api|oauth2|login\/oauth2|ws|images|css)\b/.test(href)) return;

    event.preventDefault();
    window.history.pushState({}, '', href);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

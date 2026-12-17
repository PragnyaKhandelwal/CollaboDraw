import { useLayoutEffect } from 'react';

const loadedPages = new Set<string>();

/**
 * Loads a page-specific stylesheet only while that page is mounted, so the
 * per-template <style> blocks keep their exact original rules without different
 * pages' shared class names (e.g. .template-card) colliding with each other.
 *
 * Uses useLayoutEffect, keeps previous page styles until new ones finish loading,
 * and briefly hides unstyled DOM to eliminate FOUC during route transitions.
 */
export function usePageStyles(pages: string[]) {
  const key = pages.join(',');

  useLayoutEffect(() => {
    let active = true;
    const staleLinks = Array.from(
      document.querySelectorAll<HTMLLinkElement>('link[data-page-style]'),
    ).filter((el) => !pages.includes(el.dataset.pageStyle || ''));

    const allReady = pages.every((p) => loadedPages.has(p));
    if (!allReady) {
      document.documentElement.style.visibility = 'hidden';
    }

    let pending = 0;
    let safetyTimer: number | null = null;

    const finishIfReady = () => {
      if (!active) return;
      if (pending <= 0) {
        staleLinks.forEach((el) => el.remove());
        document.documentElement.style.visibility = '';
      }
    };

    const newLinks: HTMLLinkElement[] = [];
    pages.forEach((page) => {
      const existing = document.querySelector<HTMLLinkElement>(
        `link[data-page-style="${page}"]`,
      );
      if (existing) {
        loadedPages.add(page);
        return;
      }

      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `/css/pages/${page}.css`;
      link.dataset.pageStyle = page;

      if (!loadedPages.has(page)) {
        pending += 1;
        const done = () => {
          loadedPages.add(page);
          pending -= 1;
          finishIfReady();
        };
        link.addEventListener('load', done, { once: true });
        link.addEventListener('error', done, { once: true });
      }

      document.head.appendChild(link);
      newLinks.push(link);
    });

    if (pending === 0) {
      finishIfReady();
    } else {
      safetyTimer = window.setTimeout(() => {
        if (!active) return;
        staleLinks.forEach((el) => el.remove());
        document.documentElement.style.visibility = '';
      }, 1500);
    }

    return () => {
      active = false;
      if (safetyTimer !== null) window.clearTimeout(safetyTimer);
      document.documentElement.style.visibility = '';
    };
  }, [key]);
}

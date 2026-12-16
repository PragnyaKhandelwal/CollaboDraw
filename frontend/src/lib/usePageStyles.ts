import { useEffect } from 'react';

/**
 * Loads a page-specific stylesheet only while that page is mounted, so the
 * per-template <style> blocks keep their exact original rules without different
 * pages' shared class names (e.g. .template-card) colliding with each other.
 */
export function usePageStyles(pages: string[]) {
  useEffect(() => {
    const links: HTMLLinkElement[] = [];
    pages.forEach((page) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `/css/pages/${page}.css`;
      link.dataset.pageStyle = page;
      document.head.appendChild(link);
      links.push(link);
    });
    return () => {
      links.forEach((link) => link.remove());
    };
  }, [pages.join(',')]);
}

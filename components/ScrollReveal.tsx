'use client';

// Fades page sections in as they scroll into view. Skipped entirely for visitors who
// ask for reduced motion. Sections only start hidden after this runs (via the
// `reveal-ready` class), so the page still shows everything if JavaScript is off.

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

export default function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const root = document.documentElement;
    const targets = Array.from(document.querySelectorAll<HTMLElement>('main section, [data-reveal]'));
    if (!('IntersectionObserver' in window) || targets.length === 0) return;

    const observer = new IntersectionObserver(
      entries => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('is-visible');
            observer.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );

    // Anything already on screen shows immediately; the rest fades in on scroll.
    for (const el of targets) {
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight) el.classList.add('is-visible');
      else observer.observe(el);
    }
    root.classList.add('reveal-ready');

    return () => observer.disconnect();
  }, [pathname]);

  return null;
}

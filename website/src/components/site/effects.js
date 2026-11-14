"use client";

import { useEffect } from "react";
import { usePathname } from "@/i18n/navigation";

// The design's motion, once per page: sections reveal as they come into view (.rv, .rv-img, .rv-stag), the numbers
// count up, and on the home page the hero drifts and dissolves as the next section rises. Nothing with reduced motion.

export function Effects() {
  const pathname = usePathname();
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const $$ = (s) => Array.from(document.querySelectorAll(s));
    $$(".rv-stag").forEach((g) => Array.from(g.children).forEach((c, i) => c.style.setProperty("--k", i)));
    let counted = false;
    const countUp = () => {
      if (counted || reduce) return;
      counted = true;
      $$("#stats [data-n]").forEach((el) => {
        const n = Number(el.dataset.n),
          t0 = performance.now(),
          d = 1300;
        const node = el.firstChild;
        const step = (now) => {
          const p = Math.min(1, (now - t0) / d),
            e = 1 - Math.pow(1 - p, 3);
          if (node) node.nodeValue = String(Math.round(n * e));
          if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    };
    let io = null;
    if (!reduce && "IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            if (!e.isIntersecting) return;
            e.target.classList.remove("pre");
            io.unobserve(e.target);
            if (e.target.classList.contains("rv-stag")) setTimeout(() => e.target.classList.add("done"), 1700);
            if (e.target.id === "stats") countUp();
          }),
        { rootMargin: "0px 0px 6% 0px", threshold: 0.01 },
      );
      $$(".rv,.rv-img,.rv-stag").forEach((el) => {
        if (el.dataset.primed) return;
        el.dataset.primed = "1";
        if (el.getBoundingClientRect().top > innerHeight * 0.9) {
          el.classList.add("pre");
          io.observe(el);
        } else if (el.id === "stats") setTimeout(countUp, 600);
      });
    }

    // The hero drifts and dissolves as the about section rises (home page)
    const hero = document.getElementById("top");
    const copy = document.querySelector(".hero-copy");
    const vis = document.getElementById("heroVis");
    let ticking = false,
      lastP = 0;
    const onScroll = () => {
      if (ticking || reduce || !hero || !copy || !vis) return;
      ticking = true;
      requestAnimationFrame(() => {
        const p = Math.min(1, scrollY / Math.max(1, hero.offsetHeight * 0.9));
        if (p < 1 || lastP < 1) {
          copy.style.transform = `translate3d(0,${(p * 90).toFixed(1)}px,0)`;
          copy.style.opacity = Math.max(0, 1 - p * 1.15).toFixed(3);
          vis.style.transform = `translate3d(0,${(p * 160).toFixed(1)}px,0) scale(${(1 + p * 0.06).toFixed(4)})`;
          vis.style.opacity = Math.max(0, 1 - p * 0.85).toFixed(3);
        }
        lastP = p;
        ticking = false;
      });
    };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    // A link to a section from another page (/#services): there once the page is ready
    if (location.hash.length > 1) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" }), 50);
    return () => {
      removeEventListener("scroll", onScroll);
      io?.disconnect();
    };
  }, [pathname]);
  return null;
}

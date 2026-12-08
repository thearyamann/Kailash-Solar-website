"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * Renders its children (tracking scripts) only on the real website, never on
 * localhost / 127.0.0.1 test runs, so tests can't send fake leads to Meta or Google.
 *
 * With `defer`, the scripts load on the visitor's first tap / scroll / key press,
 * or after `defer` ms — whichever comes first — so they don't slow the first paint.
 * Forms need a tap, so tracking is always loaded before any booking is sent.
 */
export default function LiveSiteOnly({ children, defer }: { children: ReactNode; defer?: number }) {
  const [live, setLive] = useState(false);
  const [go, setGo] = useState(!defer);
  useEffect(() => {
    setLive(!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname));
  }, []);
  useEffect(() => {
    if (go || !defer) return;
    const events = ["pointerdown", "touchstart", "keydown", "scroll", "mousemove"] as const;
    const start = () => setGo(true);
    const t = window.setTimeout(start, defer);
    events.forEach((e) => window.addEventListener(e, start, { once: true, passive: true }));
    return () => {
      window.clearTimeout(t);
      events.forEach((e) => window.removeEventListener(e, start));
    };
  }, [go, defer]);
  return live && go ? <>{children}</> : null;
}

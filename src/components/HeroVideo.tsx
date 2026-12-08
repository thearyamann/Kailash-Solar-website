"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Hero background: the poster image paints immediately (fast first view),
 * and the looping video only starts downloading after the page has loaded,
 * then fades in over the poster. Same look, much faster on phones.
 */
export default function HeroVideo({ src, poster, className }: { src: string; poster: string; className: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [load, setLoad] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const start = () => window.setTimeout(() => setLoad(true), 600);
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => window.removeEventListener("load", start);
  }, []);

  useEffect(() => {
    if (!load || !ref.current) return;
    ref.current.play().catch(() => {
      /* autoplay blocked (e.g. low-power mode): the poster stays */
    });
  }, [load]);

  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={poster} alt="" fetchPriority="high" decoding="async" className={className} />
      <video
        ref={ref}
        src={load ? src : undefined}
        poster={poster}
        muted
        loop
        playsInline
        preload="none"
        onPlaying={() => setPlaying(true)}
        aria-hidden="true"
        className={`${className} absolute inset-0 transition-opacity duration-700 ${playing ? "opacity-100" : "opacity-0"}`}
      />
    </>
  );
}

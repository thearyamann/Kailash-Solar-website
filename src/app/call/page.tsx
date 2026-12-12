"use client";

import { useEffect } from "react";
import Image from "next/image";
import { Phone } from "lucide-react";
import logo from "@/assets/kailash-logo.png";

const TEL = "tel:+918999999654";

// Opened from the WhatsApp "Call Us" button: starts the call right away,
// with a big button as a fallback if the phone doesn't open the dialer by itself.
export default function CallPage() {
  useEffect(() => {
    const w = window as unknown as { dataLayer?: unknown[] };
    w.dataLayer = w.dataLayer || [];
    w.dataLayer.push({ event: "phone_call_click", source: "whatsapp_call_us" });
    const t = setTimeout(() => { window.location.href = TEL; }, 150);
    return () => clearTimeout(t);
  }, []);

  return (
    <main className="min-h-[100dvh] flex flex-col items-center justify-center gap-5 px-6 bg-white text-center">
      <Image src={logo} alt="Kailash Solar" className="h-12 w-auto" priority />
      <h1 className="text-2xl font-bold font-montserrat text-slate-900">Call Kailash Solar</h1>
      <p className="text-slate-600 text-[15px]">Meerut&apos;s No.1 Solar Company</p>
      <a href={TEL} className="inline-flex items-center gap-2 h-14 px-8 rounded-full bg-[#133B76] text-white text-lg font-bold">
        <Phone className="w-5 h-5" /> 8-999-999-654
      </a>
    </main>
  );
}

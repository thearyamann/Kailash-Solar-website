"use client";
import { useState, useEffect } from "react";
import { MessageCircle, Phone, ArrowUp, Calculator, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";

const StickyCTA = () => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsVisible(window.scrollY > 500);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openWhatsApp = () => {
    if (typeof window !== 'undefined') {
      (window as any).dataLayer = (window as any).dataLayer || [];
      (window as any).dataLayer.push({
        event: "whatsapp_click",
      });
    }

    const message = encodeURIComponent("Hi, I'm interested in solar installation. Please share more details.");
    window.open(`https://wa.me/918999999654?text=${message}`, "_blank");
  };

  return (
    <>
      {/* Floating Action Buttons (Desktop Only) */}
      <div
        className={`hidden md:flex fixed right-4 bottom-4 z-50 flex-col gap-3 transition-all duration-300 ${isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 pointer-events-none"}`}
      >
        {/* Scroll to Top */}
        <button
          onClick={scrollToTop}
          className="w-12 h-12 rounded-full bg-card border border-border flex items-center justify-center hover:bg-muted transition-colors"
          aria-label="Scroll to top"
        >
          <ArrowUp className="w-5 h-5 text-foreground" />
        </button>

        {/* WhatsApp */}
        <button
          onClick={openWhatsApp}
          className="w-14 h-14 rounded-full bg-[#25D366] flex items-center justify-center hover:bg-[#128C7E] transition-colors animate-float  "
          aria-label="Chat on WhatsApp"
        >
          <MessageCircle className="w-7 h-7 text-white" />
        </button>
      </div>

      {/* Premium App-style Floating Bottom Bar (Mobile Only) */}
      <div
        className={`ks-sticky fixed left-4 right-4 z-50 md:hidden transition-all duration-500 ease-out ${
          isVisible ? "translate-y-0 opacity-100" : "translate-y-[150%] opacity-0"
        }`}
        style={{ bottom: "max(16px, env(safe-area-inset-bottom))" }}
      >
        <div className="bg-white border border-slate-200 rounded-[26px] p-1.5 pl-2 flex items-center gap-1">
          {[
            { label: "Home", icon: <Home className="w-[21px] h-[21px]" strokeWidth={2} />, onClick: scrollToTop, cls: "text-slate-600" },
            { label: "Savings", icon: <Calculator className="w-[21px] h-[21px]" strokeWidth={2} />, href: "/quote", cls: "text-slate-600" },
            { label: "WhatsApp", icon: <MessageCircle className="w-[21px] h-[21px]" strokeWidth={2} />, onClick: openWhatsApp, cls: "text-[#1FAF55]" },
          ].map((t) => {
            const inner = (
              <>
                {t.icon}
                <span className="text-[10.5px] font-semibold leading-none mt-1 text-slate-600">{t.label}</span>
              </>
            );
            const cls = `flex-1 min-w-0 h-[52px] rounded-[18px] flex flex-col items-center justify-center active:bg-slate-100 transition-colors ${t.cls}`;
            return t.href ? (
              <Link key={t.label} href={t.href} className={cls} aria-label={t.label}>{inner}</Link>
            ) : (
              <button key={t.label} onClick={t.onClick} className={cls} aria-label={t.label}>{inner}</button>
            );
          })}

          <a 
            href="tel:+918999999654"
            className="h-[52px] bg-[#133B76] text-white rounded-[20px] px-5 sm:px-7 flex items-center whitespace-nowrap flex-shrink-0 justify-center gap-2 font-bold text-[15px] transition-transform active:scale-95"
            aria-label="Call Us Now"
            onClick={() => {
              if (typeof window !== 'undefined') {
                (window as any).dataLayer = (window as any).dataLayer || [];
                (window as any).dataLayer.push({
                  event: 'phone_call_click'
                });
              }
              // Meta Pixel Conversion Tracking
              if (typeof window !== 'undefined' && (window as any).fbq) {
                (window as any).fbq('track', 'Contact');
              }
            }}
          >
            <Phone className="w-[18px] h-[18px]" strokeWidth={2.2} />
            Call Now
          </a>
          
        </div>
      </div>
    </>
  );
};

export default StickyCTA;

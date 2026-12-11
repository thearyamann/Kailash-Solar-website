import { Metadata } from 'next';
import Header from '@/components/Header';
import HeroVideo from '@/components/HeroVideo';
import Footer from '@/components/Footer';
import StickyCTA from '@/components/StickyCTA';
import { BookVisitModal } from '@/components/BookVisitModal';
import { SolarConsultationForm } from '@/components/SolarConsultationForm';
import BlogSection from "@/components/BlogSection";
import HomeInstallationsMap from '@/components/installations/HomeInstallationsMap';
import { Button } from '@/components/ui/button';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { 
  ArrowRight, Phone, CheckCircle2, ShieldCheck, Zap, 
  MapPin, Star, Sun, Calculator, Building2, 
  Wrench, FileText, IndianRupee, TrendingUp, Leaf, ChevronRight, Users, Plus
} from 'lucide-react';
import Link from 'next/link';

// Asset Imports
import residential1 from '@/assets/residential-1.webp';
import residential2 from '@/assets/residential-2.webp';
import project1 from '@/assets/solar-project-1.jpg';
import project2 from '@/assets/solar-project-2.jpg';
import project3 from '@/assets/solar-project-3.jpg';


import Image from 'next/image';

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "LocalBusiness",
      "name": "Kailash Solar Private Limited",
      "image": "https://www.kailashsolar.com/og-image.jpg",
      "@id": "https://www.kailashsolar.com/solar-company-meerut/#localbusiness",
      "url": "https://www.kailashsolar.com/solar-company-meerut",
      "telephone": "+918999999654",
      "email": "sales@kailashsolar.com",
      "address": {
        "@type": "PostalAddress",
        "streetAddress": "62, Sec 3, Industrial Area, Shatabdi Nagar",
        "addressLocality": "Meerut",
        "addressRegion": "Uttar Pradesh",
        "postalCode": "250103",
        "addressCountry": "IN"
      },
      "geo": {
        "@type": "GeoCoordinates",
        "latitude": 28.9845,
        "longitude": 77.7064
      },
      "openingHoursSpecification": {
        "@type": "OpeningHoursSpecification",
        "dayOfWeek": ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"],
        "opens": "09:00",
        "closes": "18:00"
      },
      "areaServed": ["Meerut", "Ghaziabad", "Muzaffarnagar", "Hapur", "Bulandshahr"],
      "description": "Kailash Solar is a UPNEDA-registered and PM Surya Ghar empanelled solar EPC company in Meerut, offering rooftop solar installation, subsidy assistance, and net metering for homes and businesses.",
      "sameAs": [
        "https://www.kailashsolar.com"
      ]
    },
    {
      "@type": "BreadcrumbList",
      "itemListElement": [
        {
          "@type": "ListItem",
          "position": 1,
          "name": "Home",
          "item": "https://www.kailashsolar.com"
        },
        {
          "@type": "ListItem",
          "position": 2,
          "name": "Solar Company in Meerut",
          "item": "https://www.kailashsolar.com/solar-company-meerut"
        }
      ]
    }
  ]
};

const SolarCompanyMeerut = () => {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

      {/* Auto-opening popup modal (same as homepage) */}
      <BookVisitModal autoOpenDelay={25000} />

      <Header />

      <section id="home" className="relative min-h-[75dvh] md:min-h-[80vh] flex flex-col justify-between md:justify-center overflow-hidden pt-20 pb-0 md:pb-10">
        <div className="absolute inset-0 w-full h-full z-0 overflow-hidden">
          <HeroVideo
            src="/opt/hero-loop.mp4"
            poster="/opt/hero-loop-poster.webp"
            className="w-full h-full object-cover object-[92%_0%] md:object-[50%_0%] scale-x-[-1]"
          />
          {/* Lighter dark overlay to keep text readable but show more video */}
          <div className="absolute inset-0 bg-slate-900/30" />
          {/* Bottom shadow for logos */}
          <div className="absolute inset-x-0 bottom-0 h-[80%] md:h-[70%] bg-gradient-to-t from-black md:from-black/80 via-black/90 md:via-black/50 to-transparent pointer-events-none" />
        </div>
        
        <div className="container relative z-10 mx-auto px-0 sm:px-6 flex flex-col flex-grow h-full md:grid md:grid-cols-12 md:gap-8 lg:gap-12 md:items-center">
          
          {/* TEXT BLOCK: Centered on mobile, normal grid on desktop */}
          <div className="px-4 md:px-0 flex-grow flex flex-col justify-center md:col-span-7 space-y-4 md:space-y-5 pt-6 md:pt-0">

            <h1 className="text-[length:min(calc(7.9vw_-_3px),30px)] md:text-[min(3.2vw,48px)] leading-[1.15] [text-wrap:balance] font-bold font-montserrat text-white tracking-tight mt-2 md:mt-0">
              {/* Two lines: balanced over two lines on phones, "Meerut's No.1 Solar Company" / "for Home Solar" on desktop */}
              <span className="md:block md:whitespace-nowrap animate-in fade-in duration-700 fill-mode-both">
                Meerut's No.1 Solar Company
              </span>{' '}
              <span className="md:block text-white animate-in fade-in duration-700 delay-300 fill-mode-both md:mt-2">for <span className="text-accent">Home Solar</span></span>
            </h1>
            
            <p className="text-[16px] md:text-xl text-white/90 font-medium leading-snug max-w-xl pb-20 md:pb-12 animate-in fade-in slide-in-from-bottom-6 duration-700 delay-500 fill-mode-both">
              Install rooftop solar and claim up to <span className="text-accent md:text-white font-extrabold">₹1,08,000 PM Surya Ghar subsidy</span> — with easy EMIs and a free site visit.
            </p>
            
            <div className="grid grid-cols-3 gap-2 md:flex md:items-center md:gap-6 pt-1 md:pt-2 text-sm font-semibold text-white animate-in fade-in slide-in-from-bottom-6 duration-700 delay-700 fill-mode-both">
              
              {/* Block 1: PM Surya Ghar Vendor */}
              <div className="flex flex-col md:flex-row items-center justify-start gap-2 md:gap-3 text-center md:text-left">
                <Image src="/pmsurya.webp" alt="PM Surya Ghar Vendor" width={150} height={50} priority className="h-10 md:h-12 w-auto object-contain brightness-0 invert flex-shrink-0" />
                <div className="hidden md:block w-[1px] h-10 bg-white/30" />
                <h4 className="text-white font-bold text-[10px] leading-[1.1] md:text-xs md:tracking-wide">PM Surya Ghar<br/>Vendor</h4>
              </div>

              {/* Block 2: MNRE */}
              <div className="flex flex-col md:flex-row items-center justify-start gap-2 md:gap-3 text-center md:text-left">
                <Image src="/opt/mnre-logo-v2.webp" alt="MNRE" width={150} height={50} priority className="h-10 md:h-12 w-auto object-contain brightness-0 invert flex-shrink-0" />
                <div className="hidden md:block w-[1px] h-10 bg-white/30" />
                <h4 className="text-white font-bold text-[10px] leading-[1.1] md:text-xs md:tracking-wide">MNRE<br/>Approved</h4>
              </div>

              {/* Block 3: UPNEDA */}
              <div className="flex flex-col md:flex-row items-center justify-start gap-1 md:gap-3 text-center md:text-left">
                <Image src="/upneda-white.png" alt="UPNEDA Approved" width={100} height={100} priority className="h-12 md:h-14 w-auto object-contain brightness-0 invert flex-shrink-0 -mb-1 md:mb-0" />
                <div className="hidden md:block w-[1px] h-10 bg-white/30" />
                <h4 className="text-white font-bold text-[10px] leading-[1.1] md:text-xs md:tracking-wide">UPNEDA<br/>Approved</h4>
              </div>
            </div>

            <div className="pt-2 md:pt-3 animate-in fade-in slide-in-from-bottom-6 duration-700 delay-1000 fill-mode-both">
              <div className="hidden md:inline-flex items-center gap-2.5 px-4 py-1.5 md:py-2 bg-white/20 backdrop-blur-md border border-white/40 rounded-full text-white font-bold text-xs md:text-sm">
                <Zap className="w-3.5 h-3.5 md:w-4 md:h-4 text-accent fill-accent" /> &quot;Fastest Subsidy Approval in UP&quot;
              </div>
            </div>
          </div>

          {/* FORM BLOCK: Bottom sheet on mobile, right column on desktop */}
          <div className="w-full md:col-span-5 animate-in fade-in duration-500 mt-6 md:mt-0">
            <SolarConsultationForm />
          </div>
        </div>
      </section>

      {/* Trust band — clean 2×2 on phones, one row on desktop, even hairline dividers */}
      <section className="bg-primary text-white relative z-20">
        <div className="container mx-auto px-4 py-6 md:py-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-white/15 rounded-[24px] overflow-hidden">
            {[
              { icon: <Star className="w-5 h-5 text-accent" />, v: "4.9/5", k: "Google reviews" },
              { icon: <ShieldCheck className="w-5 h-5 text-accent" />, v: "15+ years", k: "Solar experience" },
              { icon: <FileText className="w-5 h-5 text-accent" />, v: "MNRE", k: "Approved vendor" },
              { icon: <Zap className="w-5 h-5 text-accent" />, v: "200+", k: "Meerut projects" },
            ].map((s) => (
              <div key={s.k} className="bg-primary flex items-center gap-3 px-4 py-4 md:justify-center md:py-5">
                <span className="w-10 h-10 rounded-full bg-white/10 grid place-items-center shrink-0">{s.icon}</span>
                <span className="min-w-0">
                  <span className="block font-bold text-lg md:text-xl font-montserrat leading-tight">{s.v}</span>
                  <span className="block text-[12px] md:text-sm text-white/75 font-medium leading-tight">{s.k}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Why Choose Us (Floating Images Layout) */}
      <section id="about" className="pt-16 pb-10 lg:py-24 bg-slate-50">
        <div className="container mx-auto px-4">
          <div className="text-center max-w-3xl mx-auto mb-12 lg:mb-20">
            <h2 className="text-3xl md:text-5xl font-bold font-montserrat mb-6 text-slate-900">Why Choose Kailash Solar in <span className="text-accent">Meerut?</span></h2>
            <p className="text-lg text-slate-600 font-medium">As a local Meerut company, we understand the specific energy needs of our city. We provide end-to-end solar EPC solutions with unmatched quality.</p>
          </div>
          
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-8 md:gap-x-12 md:gap-y-16">
            {[
              { title: "Local Meerut Company", desc: "Based right here in Meerut, ensuring ultra-fast service and support whenever you need it.", img: "/opt/engineer.webp" },
              { title: "Subsidy Assistance", desc: "We handle the entire PM Surya Ghar Yojana subsidy paperwork for you from start to finish.", img: "/opt/subsidy.webp" },
              { title: "Tier-1 Solar Panels", desc: "We only use premium Tier-1 modules (Adani, Waaree) built for maximum efficiency.", img: "/opt/solarpanel.webp" },
              { title: "Expert Engineers", desc: "Our in-house professional engineers guarantee safe, structurally sound, and aesthetic rooftop installations.", img: "/opt/expert.webp" },
              { title: "30-Year Warranty", desc: "Enjoy complete peace of mind with a 30-year performance warranty on your solar panels.", img: "/opt/warranty.webp" },
              { title: "Quick Installation", desc: "From site survey to commissioning, we complete residential projects in record time.", img: "/opt/installation.webp" },
            ].map((feature, i) => (
              <div key={i} className="flex flex-col items-center text-center group">
                <div className="w-32 h-32 sm:w-40 sm:h-40 md:w-56 md:h-56 rounded-2xl overflow-hidden mb-4 md:mb-8 transition-all duration-500 ">
                  <img src={feature.img} alt={feature.title} loading="lazy" decoding="async" width={600} height={600} className="w-full h-full object-cover transition-transform duration-700 " />
                </div>
                <h3 className="text-[14px] sm:text-base md:text-2xl font-bold mb-1.5 md:mb-3 text-slate-900 leading-tight">{feature.title}</h3>
                <p className="text-[11px] sm:text-sm md:text-base text-slate-600 leading-snug md:leading-relaxed max-w-sm line-clamp-3 md:line-clamp-none mt-1">{feature.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Benefits of Solar (Native App Mobile / Elegant Desktop) */}
      <section id="services" className="pt-6 pb-12 lg:py-24 bg-slate-50 lg:bg-background">
        <div className="container mx-auto px-4 lg:px-4">
          <div className="flex flex-col lg:flex-row items-center gap-6 lg:gap-16">
            
            <div className="w-full lg:w-1/2 relative group">
              <div className="hidden lg:block absolute inset-0 bg-accent/20 rounded-[2rem] transform rotate-3 transition-transform duration-500 group-hover:rotate-6" />
              <img src="/opt/van.webp" alt="Benefits of solar panels in Meerut" loading="lazy" decoding="async" width={1100} height={1467} className="relative rounded-2xl lg:rounded-[2rem] w-full object-cover z-10" />
            </div>

            <div className="w-full lg:w-1/2 space-y-6 lg:space-y-8">
              <div className="text-center lg:text-left">
                <h2 className="text-[26px] md:text-5xl font-bold font-montserrat text-slate-900 leading-[1.2] mb-2 lg:mb-0">
                  Smart Reasons to Install Solar
                </h2>
                <p className="lg:hidden text-[15px] text-slate-500 mt-2">Why Meerut is switching to rooftop solar</p>
              </div>
              
              <ul className="space-y-5 lg:space-y-8">
                {[
                  { title: <>Reduce Bills by 95%<sup>*</sup></>, desc: "Generate your own power and drastically reduce reliance on the PVVNL grid." },
                  { title: "Government Subsidy", desc: "Get direct bank transfers up to ₹1,08,000 under the PM Surya Ghar Yojana." },
                  { title: "High ROI & Payback", desc: "Recover your investment in 3-4 years and enjoy free electricity for 25+ years." },
                  { title: "Eco-Friendly Power", desc: "Reduce your carbon footprint and contribute to a greener, cleaner Meerut." },
                ].map((item, i) => (
                  <li key={i} className="flex gap-4 lg:gap-5 items-start">
                    <div className="shrink-0 w-10 h-10 lg:w-12 lg:h-12 rounded-xl bg-accent/10 flex items-center justify-center border border-accent/20">
                      <CheckCircle2 className="w-5 h-5 lg:w-6 lg:h-6 text-accent" />
                    </div>
                    <div>
                      <h4 className="text-[16px] lg:text-xl font-bold mb-1 text-slate-900 leading-tight">{item.title}</h4>
                      <p className="text-[14px] lg:text-[16px] text-slate-600 leading-relaxed">{item.desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Kailash homes map (trust) */}
      <HomeInstallationsMap />

      {/* Happy customers — swipe on phones, grid on desktop */}
      <section className="py-12 lg:py-20 bg-slate-50">
        <div className="container mx-auto px-4 max-w-6xl">
          <div className="text-center max-w-2xl mx-auto mb-8 lg:mb-12">
            <h2 className="text-[28px] md:text-5xl font-bold font-montserrat text-slate-900 leading-[1.15] mb-3">Happy solar customers</h2>
            <p className="text-[15px] md:text-lg text-slate-600 font-medium">Families across Meerut who cut their electricity bills with Kailash Solar.</p>
          </div>

          <div className="-mx-4 px-4 flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-px-4 ks-noscroll md:mx-0 md:px-0 md:grid md:grid-cols-3 md:gap-5 md:overflow-visible">
            {[
              { location: "Shastri Nagar", img: "/opt/happy-customer-1.webp" },
              { location: "Pallavpuram", img: "/opt/happy-customer-2.webp" },
              { location: "Modipuram", img: "/opt/happy-customer-3.webp" },
              { location: "Partapur", img: "/opt/happy-customer-5.webp" },
              { location: "Jagriti Vihar", img: "/opt/happy-customer-6.webp" },
              { location: "Ganga Nagar", img: "/opt/ganganagar.webp" },
            ].map((c) => (
              <BookVisitModal key={c.location}>
                <div className="relative shrink-0 w-[68%] sm:w-[45%] md:w-auto snap-start rounded-[22px] overflow-hidden aspect-[4/5] md:aspect-[4/3] bg-slate-200 cursor-pointer group">
                  <img src={c.img} alt={`Kailash Solar customer in ${c.location}, Meerut`} loading="lazy" decoding="async" className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                  <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/60 to-transparent" />
                  <span className="absolute left-3 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[12px] md:text-sm font-semibold text-slate-800">
                    <MapPin className="w-3.5 h-3.5 text-primary" /> {c.location}, Meerut
                  </span>
                </div>
              </BookVisitModal>
            ))}
          </div>

          <BookVisitModal>
            <button className="mt-4 md:mt-5 w-full rounded-[22px] bg-primary text-white px-5 py-4 md:py-5 flex items-center justify-between gap-4 text-left">
              <span className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-full bg-white/10 grid place-items-center shrink-0"><Users className="w-5 h-5 text-accent" /></span>
                <span>
                  <span className="block font-bold text-lg md:text-xl font-montserrat leading-tight">200+ happy customers</span>
                  <span className="block text-[13px] md:text-sm text-white/75">Be the next home in your colony</span>
                </span>
              </span>
              <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-accent px-4 h-10 text-sm font-bold">Book visit <ArrowRight className="w-4 h-4" /></span>
            </button>
          </BookVisitModal>
        </div>
      </section>

      {/* PM Surya Ghar subsidy */}
      <section id="residential" className="py-12 lg:py-20 bg-primary text-white">
        <div className="container mx-auto px-4 max-w-4xl text-center">
          <span className="inline-block bg-accent text-white px-4 py-1.5 rounded-full text-[12px] md:text-sm font-bold tracking-wide mb-4">GOVERNMENT SUBSIDY</span>
          <h2 className="text-[28px] md:text-5xl font-bold font-montserrat leading-[1.15] mb-3">PM Surya Ghar Yojana in Meerut</h2>
          <p className="text-[15px] md:text-lg text-white/85 font-medium max-w-2xl mx-auto mb-7 md:mb-10">As an MNRE-approved vendor, Kailash Solar helps you claim the full subsidy, straight to your bank account.</p>

          <div className="grid grid-cols-3 gap-2 md:gap-4 mb-7 md:mb-10">
            {[
              { kw: "1 kW", amt: "₹45,000", split: "₹30k Central + ₹15k UP" },
              { kw: "2 kW", amt: "₹90,000", split: "₹60k Central + ₹30k UP" },
              { kw: "3 kW+", amt: "₹1,08,000", split: "Central + UP combined" },
            ].map((s) => (
              <div key={s.kw} className="rounded-[20px] bg-white/10 px-2 py-4 md:px-5 md:py-6">
                <div className="text-[12px] md:text-sm font-semibold text-white/75">{s.kw} system</div>
                <div className="text-[17px] md:text-3xl font-bold font-montserrat text-accent leading-tight mt-1">{s.amt}</div>
                <div className="text-[10px] md:text-[13px] text-white/65 mt-1 leading-tight">{s.split}</div>
              </div>
            ))}
          </div>

          <BookVisitModal>
            <Button className="w-full md:w-auto h-12 md:h-14 px-10 rounded-full text-[16px] md:text-lg font-bold bg-accent hover:bg-accent/90 text-white transition-transform active:scale-95">
              Check your eligibility
            </Button>
          </BookVisitModal>
        </div>
      </section>

      {/* Reviews — swipe on phones */}
      <section className="py-12 lg:py-20 bg-background">
        <div className="container mx-auto px-4 max-w-6xl">
          <h2 className="text-[28px] md:text-5xl font-bold font-montserrat text-slate-900 leading-[1.15] mb-8 lg:mb-12 text-center">What Meerut says about us</h2>
          <div className="-mx-4 px-4 flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-px-4 ks-noscroll md:mx-0 md:px-0 md:grid md:grid-cols-3 md:gap-5 md:overflow-visible">
            {[
              { name: "Rahul Verma", area: "Ganga Nagar", text: "Kailash Solar is truly the best solar company in Meerut. They installed a 5kW system at my home in Ganga Nagar. The process was smooth, and they handled the entire subsidy paperwork. My electricity bill is now zero!" },
              { name: "Amit Agarwal", area: "Partapur", text: "Excellent service and highly professional team. We needed a commercial solar setup for our factory in Partapur. Kailash Solar completed it on time with top-quality Adani panels. Highly recommended solar dealer." },
              { name: "Dr. Sneha Sharma", area: "Shastri Nagar", text: "Got a 3kW rooftop solar installed in Shastri Nagar. The finishing is very neat. The engineering team was very polite and explained everything about the inverter and net metering clearly." }
            ].map((r) => (
              <div key={r.name} className="shrink-0 w-[85%] sm:w-[60%] md:w-auto snap-start bg-slate-50 rounded-[22px] p-5 md:p-7 flex flex-col">
                <div className="flex text-accent gap-0.5 mb-3">{[...Array(5)].map((_, j) => <Star key={j} className="w-4 h-4 fill-current" />)}</div>
                <p className="text-slate-700 text-[15px] md:text-base leading-relaxed flex-grow">&ldquo;{r.text}&rdquo;</p>
                <div className="flex items-center gap-3 mt-5">
                  <span className="w-10 h-10 rounded-full bg-primary/10 grid place-items-center text-primary font-bold">{r.name.charAt(0)}</span>
                  <span>
                    <span className="block font-bold text-slate-900 text-[15px] leading-tight">{r.name}</span>
                    <span className="block text-[13px] text-slate-500">{r.area}, Meerut</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 9. FAQs */}
      <section className="py-12 lg:py-20 bg-slate-50">
        <div className="container mx-auto px-4 max-w-4xl">
          <h2 className="text-[28px] md:text-5xl font-bold font-montserrat mb-8 lg:mb-12 text-center text-slate-900 leading-[1.15]">Frequently asked questions</h2>
          <Accordion type="single" collapsible className="w-full bg-white rounded-[22px] border border-slate-200/70 px-5 md:px-8">
            {[
              {
                q: "What is the cost of solar panels in Meerut?",
                a: "The cost depends on the system size. A standard 3kW system in Meerut costs approximately ₹2,00,000 before subsidy. With the combined subsidy of up to ₹1,08,000, your effective cost becomes highly affordable."
              },
              {
                q: "Do you help with the PM Surya Ghar Subsidy?",
                a: "Yes! As a government-empanelled solar installer in Meerut, Kailash Solar assists you with the complete PM Surya Ghar Yojana application process, from portal registration to final inspection."
              },
              {
                q: "How long does solar installation take?",
                a: "For residential rooftop solar in Meerut, the physical installation takes just 1-2 days. The complete process, including net metering and discom approvals, typically takes 2-4 weeks."
              },
              {
                q: "What warranty do you provide?",
                a: "We offer a 30-year performance warranty on solar panels and standard manufacturer warranties on inverters (typically 5-10 years), ensuring your investment is completely secure."
              },
              {
                q: "Do I need to clean the solar panels?",
                a: "Yes, dust accumulates on panels and can reduce efficiency. We recommend cleaning your rooftop solar panels in Meerut with water every 15-20 days for optimal performance."
              },
              {
                q: "How much space is required for a 3kW solar system?",
                a: "A 3kW residential solar system typically requires about 300 sq.ft of shadow-free rooftop space."
              },
              {
                q: "What brands of solar panels do you use?",
                a: "We only use Tier-1 solar panels from top manufacturers like Adani Solar, Waaree, and Vikram Solar to ensure maximum durability and power generation."
              },
              {
                q: "Is financing available for solar installation?",
                a: "Yes, we partner with leading banks to offer easy EMI financing options for homeowners and businesses in Meerut who want to switch to solar without high upfront costs."
              }
            ].map((faq, i) => (
              <AccordionItem key={i} value={`item-${i}`} className="border-b last:border-0 border-slate-100">
                <AccordionTrigger className="text-left font-bold text-[15px] md:text-lg py-4 md:py-5 hover:text-primary transition-colors hover:no-underline">
                  {faq.q}
                </AccordionTrigger>
                <AccordionContent className="text-slate-600 leading-relaxed pb-4 md:pb-5 text-[15px] md:text-base">
                  {faq.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* 10. Blog Section for SEO */}
      <div id="blogs">
        <BlogSection limit={3} />
      </div>

      {/* 11 & 12. CTA & Form Section */}
      <section id="contact" className="py-14 lg:py-24 text-white relative overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/opt/panel.webp" alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-primary/60"></div>
        <div className="container mx-auto px-4 relative z-10">
          <div className="text-center max-w-3xl mx-auto space-y-5 md:space-y-8">
            <h2 className="text-[30px] md:text-6xl font-bold font-montserrat leading-tight">Ready to go solar in Meerut?</h2>
            <p className="text-[16px] md:text-xl text-white/90 font-medium">Join hundreds of happy homeowners and businesses in Meerut. Book a free site survey today and find out exactly how much you can save.</p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 md:gap-4 pt-2 md:pt-6">
              <BookVisitModal>
                <Button className="h-14 w-full sm:w-auto px-10 rounded-full text-lg font-bold bg-accent hover:bg-accent/90 text-white transition-transform active:scale-95">
                  Book Free Site Survey
                </Button>
              </BookVisitModal>
              <Link href="/quote" className="w-full sm:w-auto">
                <Button className="h-14 w-full px-10 rounded-full text-lg font-bold bg-white text-primary hover:bg-slate-100 transition-transform active:scale-95">
                  Calculate Savings
                </Button>
              </Link>
            </div>
            <p className="pt-4 text-white/80 font-medium">Or speak with a solar expert immediately at <a href="tel:+918999999654" className="font-bold underline text-white hover:text-white/80 transition-colors whitespace-nowrap">8-999-999-654</a></p>
          </div>
        </div>
      </section>

      <Footer />
      <StickyCTA />
    </div>
  );
}
export default SolarCompanyMeerut;

import type { Metadata } from "next";
import Link from "next/link";
import InstallationsExplorer from "@/components/installations/InstallationsExplorer";

export const metadata: Metadata = {
  title: { absolute: "Homes We've Powered in Meerut, Modipuram & Modinagar | Kailash Solar" },
  description:
    "See rooftop solar systems Kailash Solar has installed near you — area, system size and subsidy for every home.",
  // Sample data for now: keep out of search until real installs are added.
  robots: { index: false, follow: false },
};

// Private preview key: the map opens only with ?preview=<key> until real installs replace the sample data.
import { MAP_PREVIEW_KEY as PREVIEW_KEY } from "@/components/installations/shared";

export default function Page({ searchParams }: { searchParams: { preview?: string } }) {
  if (searchParams?.preview !== PREVIEW_KEY) {
    return (
      <main className="fixed inset-0 grid place-items-center bg-white px-6 text-center">
        <div>
          <h1 className="font-montserrat text-[26px] font-extrabold text-[#0B1B33]">Our installations map is coming soon.</h1>
          <p className="mt-2 text-[15px] text-[#6B7486]">Book a free site visit to see Kailash Solar homes near you.</p>
          <Link href="/book-visit" className="mt-5 inline-flex h-12 items-center rounded-[14px] bg-[#133B76] px-6 font-bold text-white">
            Book a free site visit
          </Link>
        </div>
      </main>
    );
  }
  return (
    <>
      <link rel="preconnect" href="https://tile.openstreetmap.org" crossOrigin="" />
      <link rel="dns-prefetch" href="https://tile.openstreetmap.org" />
      {/* First map squares over Meerut–Modinagar: download before the map code runs */}
      <link rel="preload" as="image" href="https://tile.openstreetmap.org/11/1465/850.png" />
      <link rel="preload" as="image" href="https://tile.openstreetmap.org/11/1466/850.png" />
      <link rel="preload" as="image" href="https://tile.openstreetmap.org/11/1465/851.png" />
      <link rel="preload" as="image" href="https://tile.openstreetmap.org/11/1466/851.png" />
      <link rel="preload" as="image" href="https://tile.openstreetmap.org/11/1465/852.png" />
      <link rel="preload" as="image" href="https://tile.openstreetmap.org/11/1466/852.png" />
      <InstallationsExplorer />
    </>
  );
}

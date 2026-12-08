import type { Metadata } from "next";
import InstallationsExplorer from "@/components/installations/InstallationsExplorer";

export const metadata: Metadata = {
  title: { absolute: "Homes We've Powered in Meerut, Modipuram & Modinagar | Kailash Solar" },
  description:
    "See rooftop solar systems Kailash Solar has installed near you — area, system size and subsidy for every home.",
  // Preview with sample data: keep out of search until real installs are added.
  robots: { index: false, follow: false },
};

export default function Page() {
  return <InstallationsExplorer />;
}

import { Metadata } from "next";

// Landing page for the "Call Us" button in WhatsApp campaigns: opens the phone dialer.
export const metadata: Metadata = {
  title: "Call Kailash Solar",
  robots: { index: false, follow: false },
};

export default function CallLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

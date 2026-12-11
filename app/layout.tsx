import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MyShop — Everyday essentials",
  description: "Shop products from MyShop. Simple shopping, secure Razorpay checkout."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
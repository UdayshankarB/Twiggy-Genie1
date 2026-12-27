import type { Metadata } from "next";
import "./globals.css";
import { CartProvider } from "@/components/CartProvider";
import { Navbar } from "@/components/Navbar";
import { GenieDrawer } from "@/components/GenieDrawer";

export const metadata: Metadata = {
  title: "Twiggy — Safe Food Delivery & Genie Assistant",
  description:
    "Discover restaurants and order safely across 6 Indian cities. Every allergen, diet rule, and order confirmation is enforced in code.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <CartProvider>
          <Navbar />
          <main className="mx-auto max-w-6xl px-3 py-5 pb-24 sm:px-5 sm:py-6">
            {children}
          </main>
          <GenieDrawer />
        </CartProvider>
      </body>
    </html>
  );
}

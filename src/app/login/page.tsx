"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TwiggyLogo } from "@/components/TwiggyLogo";
import { useCart } from "@/components/CartProvider";

export default function LoginPage() {
  const router = useRouter();
  const { refreshUser } = useCart();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Login failed.");
        return;
      }
      await refreshUser();
      router.push("/");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-8">
      <div className="card space-y-5 p-6 sm:p-7">
        <div className="space-y-3">
          <TwiggyLogo size={38} />
          <div>
            <h1 className="text-2xl font-extrabold text-[#15211C]">Welcome back</h1>
            <p className="text-sm text-[#58665F]">
              Log in to order safely with your saved diet, allergens, and address.
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-[#15211C]">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3.5 py-2.5 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-[#15211C]">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3.5 py-2.5 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
            />
          </div>
          <button type="submit" disabled={loading} className="btn-primary w-full py-2.5 text-sm">
            {loading ? "Signing in..." : "Log in"}
          </button>
        </form>

        <p className="text-center text-sm text-[#58665F]">
          New to Twiggy?{" "}
          <Link href="/signup" className="font-bold text-[#0F4C3A] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}

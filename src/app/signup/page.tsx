"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CITIES, DIETS, KNOWN_ALLERGENS } from "@/lib/constants";
import { TwiggyLogo } from "@/components/TwiggyLogo";
import { useCart } from "@/components/CartProvider";

export default function SignupPage() {
  const router = useRouter();
  const { refreshUser } = useCart();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState<(typeof CITIES)[number]>("Bengaluru");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [defaultBudget, setDefaultBudget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name || undefined,
          email,
          password,
          city,
          diet,
          allergens,
          default_budget: defaultBudget ? Number(defaultBudget) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Signup failed.");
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
    <div className="mx-auto max-w-lg py-6">
      <div className="card space-y-5 p-6 sm:p-7">
        <div className="space-y-3">
          <TwiggyLogo size={38} />
          <div>
            <h1 className="text-2xl font-extrabold text-[#15211C]">Create your account</h1>
            <p className="text-sm text-[#58665F]">
              Your diet and allergen rules are enforced in code on every order.
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-[#15211C]">
                Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-2 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
                placeholder="Priya"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-[#15211C]">
                City
              </label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value as (typeof CITIES)[number])}
                className="w-full rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-2 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-[#15211C]">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-2 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
              placeholder="priya@example.com"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-[#15211C]">
              Password (min 6 chars)
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-2 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-[#15211C]">
                Diet
              </label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as (typeof DIETS)[number])}
                className="w-full rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-2 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-[#15211C]">
                Default Budget (₹, optional)
              </label>
              <input
                type="number"
                min={50}
                value={defaultBudget}
                onChange={(e) => setDefaultBudget(e.target.value)}
                className="w-full rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-2 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
                placeholder="400"
              />
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-[#15211C]">
              Allergens (hard-blocked)
            </label>
            <div className="flex flex-wrap gap-2">
              {KNOWN_ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    type="button"
                    key={a}
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-[#E4DFD3] bg-white text-[#15211C] hover:bg-[#F0EDE5]"
                    }`}
                  >
                    {active ? `✕ ${a}` : a}
                  </button>
                );
              })}
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full py-2.5 text-sm">
            {loading ? "Creating account..." : "Sign up & explore Twiggy"}
          </button>
        </form>

        <p className="text-center text-sm text-[#58665F]">
          Already have an account?{" "}
          <Link href="/login" className="font-bold text-[#0F4C3A] hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}

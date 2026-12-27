"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CITIES, DIETS, KNOWN_ALLERGENS } from "@/lib/constants";
import { Copy, Check, KeyRound } from "lucide-react";

interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address_line: string;
  lat: number;
  lng: number;
  diet: string;
  allergens: string[];
  default_budget: number | null;
}

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [mcpToken, setMcpToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/profile")
      .then(async (r) => {
        if (r.status === 401) {
          router.push("/login");
          return;
        }
        const data = await r.json();
        setProfile(data.user);
      })
      .finally(() => setLoading(false));
  }, [router]);

  function toggleAllergen(a: string) {
    if (!profile) return;
    const next = profile.allergens.includes(a)
      ? profile.allergens.filter((x) => x !== a)
      : [...profile.allergens, a];
    setProfile({ ...profile, allergens: next });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profile.name,
          city: profile.city,
          address_line: profile.address_line,
          lat: Number(profile.lat),
          lng: Number(profile.lng),
          diet: profile.diet,
          allergens: profile.allergens,
          default_budget: profile.default_budget
            ? Number(profile.default_budget)
            : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(`Error: ${data?.error?.message ?? "Failed to update profile."}`);
        return;
      }
      setProfile(data.user);
      setStatus("Saved! New rules apply immediately to cart, MCP, and Genie.");
    } finally {
      setSaving(false);
    }
  }

  async function handleMintToken() {
    const res = await fetch("/api/auth/mcp-token", { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setMcpToken(data.token);
      setCopied(false);
    }
  }

  async function copyToken() {
    if (!mcpToken) return;
    await navigator.clipboard.writeText(mcpToken);
    setCopied(true);
  }

  if (loading) return <div className="py-12 text-center text-stone-500">Loading profile...</div>;
  if (!profile) return null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="card p-6 space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Your Profile &amp; Safety Rules</h1>
          <p className="text-sm text-stone-600">
            Delivery address can only be changed here — never by an AI tool or restaurant description.
          </p>
        </div>

        {status && (
          <div
            className={`rounded-lg border p-3 text-sm ${
              status.startsWith("Error")
                ? "border-red-200 bg-red-50 text-red-700"
                : "border-green-200 bg-green-50 text-green-700"
            }`}
          >
            {status}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Name</label>
              <input
                type="text"
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">City</label>
              <select
                value={profile.city}
                onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Delivery Address
            </label>
            <input
              type="text"
              value={profile.address_line}
              onChange={(e) =>
                setProfile({ ...profile, address_line: e.target.value })
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Latitude</label>
              <input
                type="number"
                step="0.00001"
                value={profile.lat}
                onChange={(e) =>
                  setProfile({ ...profile, lat: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Longitude</label>
              <input
                type="number"
                step="0.00001"
                value={profile.lng}
                onChange={(e) =>
                  setProfile({ ...profile, lng: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Diet</label>
              <select
                value={profile.diet}
                onChange={(e) => setProfile({ ...profile, diet: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Default Budget (₹)
              </label>
              <input
                type="number"
                min={50}
                value={profile.default_budget ?? ""}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    default_budget: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                placeholder="No limit"
              />
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-stone-700">
              Allergens (hard-blocked in code)
            </label>
            <div className="flex flex-wrap gap-2">
              {KNOWN_ALLERGENS.map((a) => {
                const active = profile.allergens.includes(a);
                return (
                  <button
                    type="button"
                    key={a}
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${
                      active
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-stone-300 bg-white text-stone-700"
                    }`}
                  >
                    {active ? `✕ ${a}` : a}
                  </button>
                );
              })}
            </div>
          </div>

          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </form>
      </div>

      <div className="card p-6 space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-orange-600" />
          <h2 className="text-lg font-bold text-stone-900">Personal MCP Bearer Token</h2>
        </div>
        <p className="text-sm text-stone-600">
          Use this token to connect MCP Inspector, Claude Desktop, or any MCP client to{" "}
          <code className="rounded bg-stone-100 px-1.5 py-0.5">/mcp</code>. Only its SHA-256 hash is stored.
        </p>
        <button type="button" onClick={handleMintToken} className="btn-secondary text-sm">
          Generate new MCP token
        </button>
        {mcpToken && (
          <div className="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3">
            <code className="flex-1 break-all text-xs text-stone-800">{mcpToken}</code>
            <button
              type="button"
              onClick={copyToken}
              className="rounded-lg border border-stone-300 bg-white p-2 hover:bg-stone-100"
              title="Copy token"
            >
              {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

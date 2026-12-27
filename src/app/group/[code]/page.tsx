"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { DIETS, KNOWN_ALLERGENS } from "@/lib/constants";
import { ShieldCheck, Users } from "lucide-react";

interface GroupDetails {
  code: string;
  title: string;
  city: string;
  status: string;
  restaurant_name: string | null;
  combined_diet: string;
  combined_allergens: string[];
  participants: Array<{ id: string; name: string; diet: string; allergens: string[] }>;
  items: Array<{ id: string; dish_name: string; participant_name: string; quantity: number; line_total: number }>;
  total_amount: number;
}

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;
  const [group, setGroup] = useState<GroupDetails | null>(null);
  const [name, setName] = useState("");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [dishId, setDishId] = useState("D0001");
  const [msg, setMsg] = useState<string | null>(null);

  const loadGroup = useCallback(async () => {
    const res = await fetch(`/api/group/${code}`);
    if (res.ok) setGroup(await res.json());
  }, [code]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch(`/api/group/${code}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, diet, allergens }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data?.error?.message ?? "Could not join.");
      return;
    }
    setParticipantId(data.participant_id);
    setGroup(data);
    if (data.warnings?.length) setMsg(data.warnings.join(" "));
  }

  async function handleAddDish(e: React.FormEvent) {
    e.preventDefault();
    if (!participantId) return;
    setMsg(null);
    const res = await fetch(`/api/group/${code}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participant_id: participantId, dish_id: dishId, quantity: 1 }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(`Blocked: ${data?.error?.message ?? "Unsafe dish"}`);
      return;
    }
    setGroup(data);
    setMsg("Added safely for the whole group!");
  }

  if (!group) return <div className="py-10 text-center text-stone-500">Loading group order...</div>;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="card p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-stone-900">
            <Users className="h-5 w-5 text-purple-600" /> {group.title}
          </h1>
          <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-bold text-purple-800">
            Code: {group.code}
          </span>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-xs text-green-900">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            Active group safety rules: diet = <strong>{group.combined_diet}</strong>, blocked allergens ={" "}
            <strong>{group.combined_allergens.join(", ") || "none"}</strong>.
          </span>
        </div>
        {msg && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {msg}
          </div>
        )}
      </div>

      {!participantId ? (
        <form onSubmit={handleJoin} className="card p-6 space-y-4">
          <h2 className="font-bold text-stone-900">Join this group order</h2>
          <input
            required
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <select
            value={diet}
            onChange={(e) => setDiet(e.target.value as (typeof DIETS)[number])}
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            {DIETS.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <div className="flex flex-wrap gap-2">
            {KNOWN_ALLERGENS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() =>
                    setAllergens((prev) =>
                      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                    )
                  }
                  className={`rounded-full border px-3 py-1 text-xs ${
                    active ? "border-red-500 bg-red-50 text-red-700" : "border-stone-300"
                  }`}
                >
                  {a}
                </button>
              );
            })}
          </div>
          <button type="submit" className="btn-primary">Join Group</button>
        </form>
      ) : (
        <form onSubmit={handleAddDish} className="card p-6 space-y-3">
          <h2 className="font-bold text-stone-900">Add a dish (checked against everyone&apos;s safety rules)</h2>
          <div className="flex gap-2">
            <input
              value={dishId}
              onChange={(e) => setDishId(e.target.value)}
              placeholder="Dish ID (e.g. D0001)"
              className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <button type="submit" className="btn-primary text-sm">Add</button>
          </div>
        </form>
      )}

      <div className="card p-6 space-y-3">
        <h2 className="font-bold text-stone-900">Participants ({group.participants.length})</h2>
        <div className="flex flex-wrap gap-2">
          {group.participants.map((p) => (
            <span key={p.id} className="rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-700">
              {p.name} ({p.diet}{p.allergens.length ? ` · no ${p.allergens.join("/")}` : ""})
            </span>
          ))}
        </div>
        <h2 className="pt-2 font-bold text-stone-900">Items (Total ₹{group.total_amount})</h2>
        {group.items.length === 0 ? (
          <p className="text-xs text-stone-500">No items added yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {group.items.map((item) => (
              <li key={item.id} className="flex justify-between">
                <span>{item.dish_name} × {item.quantity} ({item.participant_name})</span>
                <span className="font-semibold">₹{item.line_total}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

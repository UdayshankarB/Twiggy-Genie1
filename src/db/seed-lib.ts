import fs from "fs";
import path from "path";
import { z } from "zod";
import { restaurants, dishes } from "./schema";
import type { TwiggyDb } from "./index";

const RestaurantRowSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  open_hours: z.string().min(1),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const DishRowSchema = z.object({
  id: z.string().min(1),
  restaurant_id: z.string().min(1),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  // Actual dataset contains spice_level 0 for mild/sweet items alongside 1..5
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number(),
});

export function resolveDatasetDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "twiggy_genie_v1"),
    path.resolve(
      process.cwd(),
      "1797832421911-twiggy_genie_v1",
      "twiggy_genie_v1"
    ),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, "restaurants.json")) &&
      fs.existsSync(path.join(dir, "dishes.json"))
    ) {
      return dir;
    }
  }
  throw new Error(
    "Could not find twiggy_genie_v1 dataset (restaurants.json, dishes.json)."
  );
}

/**
 * Idempotently seeds all 120 restaurants and 3,000 dishes, preserving exact IDs.
 */
export async function seedDatasetIntoDb(db: TwiggyDb): Promise<{
  restaurantsSeeded: number;
  dishesSeeded: number;
}> {
  const datasetDir = resolveDatasetDir();
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(datasetDir, "restaurants.json"), "utf8")
  );
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(datasetDir, "dishes.json"), "utf8")
  );

  const parsedRestaurants = z.array(RestaurantRowSchema).parse(rawRestaurants);
  const parsedDishes = z.array(DishRowSchema).parse(rawDishes);

  // Batch upsert restaurants
  await db
    .insert(restaurants)
    .values(
      parsedRestaurants.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      }))
    )
    .onConflictDoNothing({ target: restaurants.id });

  // Batch upsert dishes in chunks of 250 to stay well below Postgres parameter limits
  const chunkSize = 250;
  for (let i = 0; i < parsedDishes.length; i += chunkSize) {
    const chunk = parsedDishes.slice(i, i + chunkSize);
    await db
      .insert(dishes)
      .values(
        chunk.map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        }))
      )
      .onConflictDoNothing({ target: dishes.id });
  }

  return {
    restaurantsSeeded: parsedRestaurants.length,
    dishesSeeded: parsedDishes.length,
  };
}

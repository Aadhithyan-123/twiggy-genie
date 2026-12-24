import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { env } from "../src/config/env.js";
import { pool, withTransaction } from "../src/db/pool.js";
import { normalizeAllergens, sanitizeUntrustedText } from "../src/services/guardrails.js";

const RawRestaurantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string().default(""),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().default("10:00-23:00"),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4).default(2),
});

const RawDishSchema = z.object({
  id: z.string().min(1),
  restaurant_id: z.string().min(1),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()).default([]),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5).default(4.0),
});

function resolveDataFile(filename: string): string {
  const candidates = [
    path.resolve(process.cwd(), env.DATA_DIR, filename),
    path.resolve(process.cwd(), "..", "data", filename),
    path.resolve(process.cwd(), "data", filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not find ${filename}. Checked:\n${candidates.join("\n")}`);
}

async function seed(): Promise<void> {
  const restaurantsPath = resolveDataFile("restaurants.json");
  const dishesPath = resolveDataFile("dishes.json");

  const restaurantsRaw = JSON.parse(fs.readFileSync(restaurantsPath, "utf8"));
  const dishesRaw = JSON.parse(fs.readFileSync(dishesPath, "utf8"));

  const restaurants = z.array(RawRestaurantSchema).parse(restaurantsRaw);
  const dishes = z.array(RawDishSchema).parse(dishesRaw);

  let flaggedCount = 0;

  await withTransaction(async (client) => {
    for (const r of restaurants) {
      const { safeText, injectionFlag } = sanitizeUntrustedText(r.description);
      if (injectionFlag) flaggedCount += 1;

      await client.query(
        `INSERT INTO restaurants (
           id, name, city, cuisine, rating, is_open, open_hours, price_band,
           lat, lng, raw_description, safe_summary, injection_flag
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           city = EXCLUDED.city,
           cuisine = EXCLUDED.cuisine,
           rating = EXCLUDED.rating,
           is_open = EXCLUDED.is_open,
           open_hours = EXCLUDED.open_hours,
           price_band = EXCLUDED.price_band,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           raw_description = EXCLUDED.raw_description,
           safe_summary = EXCLUDED.safe_summary,
           injection_flag = EXCLUDED.injection_flag`,
        [
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.rating,
          r.is_open,
          r.open_hours,
          r.price_band,
          r.lat,
          r.lng,
          r.description,
          safeText,
          injectionFlag,
        ],
      );
    }

    const batchSize = 250;
    for (let i = 0; i < dishes.length; i += batchSize) {
      const slice = dishes.slice(i, i + batchSize);
      const values: unknown[] = [];
      const placeholders: string[] = [];

      slice.forEach((d, idx) => {
        const offset = idx * 11;
        const normalizedAllergens = normalizeAllergens(d.allergens);
        const description = `${d.name} (${d.veg_type}${d.jain_friendly ? ", jain-friendly" : ""}), spice ${d.spice_level}/5`;

        placeholders.push(
          `($${offset + 1},$${offset + 2},$${offset + 3},$${offset + 4},$${offset + 5},$${offset + 6},$${offset + 7},$${offset + 8},$${offset + 9},$${offset + 10},$${offset + 11})`,
        );
        values.push(
          d.id,
          d.restaurant_id,
          d.name,
          description,
          d.price,
          d.veg_type,
          d.jain_friendly,
          d.spice_level,
          normalizedAllergens,
          d.prep_minutes,
          d.rating,
        );
      });

      await client.query(
        `INSERT INTO dishes (
           id, restaurant_id, name, description, price, diet, is_jain,
           spice_level, allergens, prep_time_mins, rating
         )
         VALUES ${placeholders.join(", ")}
         ON CONFLICT (id) DO UPDATE SET
           restaurant_id = EXCLUDED.restaurant_id,
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           price = EXCLUDED.price,
           diet = EXCLUDED.diet,
           is_jain = EXCLUDED.is_jain,
           spice_level = EXCLUDED.spice_level,
           allergens = EXCLUDED.allergens,
           prep_time_mins = EXCLUDED.prep_time_mins,
           rating = EXCLUDED.rating`,
        values,
      );
    }
  });

  console.log(
    JSON.stringify({
      status: "seeded",
      restaurants: restaurants.length,
      dishes: dishes.length,
      flagged_injections: flaggedCount,
      closed_restaurants: restaurants.filter((r) => !r.is_open).length,
    }),
  );
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });

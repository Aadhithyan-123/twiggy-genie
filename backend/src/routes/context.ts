import { Router } from "express";
import { env } from "../config/env.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { resolveCityCoords } from "../services/guardrails.js";
import { getPreferenceMemory } from "../services/memory.js";

export const contextRouter = Router();

contextRouter.get("/context/suggestions", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const coords = resolveCityCoords(user.city);
    const hour = new Date().getHours();
    const mealWindow =
      hour < 11 ? "Breakfast" : hour < 16 ? "Lunch" : hour < 19 ? "Evening Chai & Snacks" : "Dinner";

    let weatherLabel = "Clear";
    let tempC: number | null = null;

    if (env.ENABLE_LIVE_WEATHER) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        const weatherRes = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,precipitation`,
          { signal: controller.signal },
        );
        clearTimeout(timeout);
        if (weatherRes.ok) {
          const data = (await weatherRes.json()) as {
            current?: { temperature_2m?: number; precipitation?: number };
          };
          tempC = typeof data.current?.temperature_2m === "number" ? Math.round(data.current.temperature_2m) : null;
          const precip = data.current?.precipitation ?? 0;
          if (precip > 0.2) weatherLabel = "Rainy";
          else if (tempC !== null && tempC >= 32) weatherLabel = "Warm";
          else if (tempC !== null && tempC <= 20) weatherLabel = "Cool";
        }
      } catch {
        weatherLabel = "Pleasant";
      }
    }

    const suggestions: string[] = [];
    if (weatherLabel === "Rainy") {
      suggestions.push(`Hot snacks or comfort curry safe for ${user.diet}`);
    } else if (weatherLabel === "Warm") {
      suggestions.push(`Light, cooling ${user.diet} meal under ₹350`);
    } else if (mealWindow === "Breakfast") {
      suggestions.push(`Quick South Indian breakfast in ${user.city}`);
    } else if (mealWindow === "Lunch") {
      suggestions.push(`Fast ${user.diet} lunch thali or bowl under ₹400`);
    } else if (mealWindow === "Evening Chai & Snacks") {
      suggestions.push(`Evening chaat or light bites in ${user.city}`);
    } else {
      suggestions.push(`Top-rated ${user.diet} dinner in ${user.city}`);
    }

    const memory = await getPreferenceMemory(user.id);
    if (memory.favoriteCuisines[0]) {
      suggestions.push(`Reorder your usual ${memory.favoriteCuisines[0]} favorite`);
    }

    res.json({
      city: user.city,
      meal_window: mealWindow,
      weather: weatherLabel,
      temp_c: tempC,
      suggestions,
      memory,
    });
  } catch (err) {
    next(err);
  }
});

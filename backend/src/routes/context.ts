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

    let weatherLabel = "Pleasant";
    let tempC: number | null = null;
    let weatherSource = "time_of_day_fallback";

    if (env.ENABLE_LIVE_WEATHER) {
      // Primary: Open-Meteo (keyless)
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
          tempC =
            typeof data.current?.temperature_2m === "number"
              ? Math.round(data.current.temperature_2m)
              : null;
          const precip = data.current?.precipitation ?? 0;
          weatherLabel =
            precip > 0.2
              ? "Rainy"
              : tempC !== null && tempC >= 32
                ? "Warm"
                : tempC !== null && tempC <= 20
                  ? "Cool"
                  : "Clear";
          weatherSource = "open_meteo";
        }
      } catch {
        weatherSource = "time_of_day_fallback";
      }

      // Optional backup provider: OpenWeatherMap (only if OPENWEATHER_API_KEY is set)
      if (weatherSource !== "open_meteo" && env.OPENWEATHER_API_KEY) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 2000);
          const owmRes = await fetch(
            `https://api.openweathermap.org/data/2.5/weather?lat=${coords.lat}&lon=${coords.lng}&units=metric&appid=${encodeURIComponent(env.OPENWEATHER_API_KEY)}`,
            { signal: controller.signal },
          );
          clearTimeout(timeout);
          if (owmRes.ok) {
            const data = (await owmRes.json()) as {
              main?: { temp?: number };
              weather?: Array<{ main?: string }>;
            };
            tempC = typeof data.main?.temp === "number" ? Math.round(data.main.temp) : null;
            const cond = (data.weather?.[0]?.main ?? "").toLowerCase();
            weatherLabel = cond.includes("rain")
              ? "Rainy"
              : tempC !== null && tempC >= 32
                ? "Warm"
                : tempC !== null && tempC <= 20
                  ? "Cool"
                  : "Clear";
            weatherSource = "openweathermap";
          }
        } catch {
          weatherSource = "time_of_day_fallback";
        }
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

    const memory = await getPreferenceMemory(user.id, user.city);
    if (memory.usualSuggestion) {
      suggestions.push(memory.usualSuggestion);
    }

    res.json({
      city: user.city,
      meal_window: mealWindow,
      weather: weatherLabel,
      weather_source: weatherSource,
      temp_c: tempC,
      suggestions,
      memory,
    });
  } catch (err) {
    next(err);
  }
});

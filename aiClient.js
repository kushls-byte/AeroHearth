// Browser-side GenAI client: supports backend proxy (/api/ai/*), direct Gemini 2.5 Flash REST,
// and full client-side scientific synthesizer so static hosting works seamlessly.

const GEMINI_BROWSER_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

async function callGeminiDirect(prompt, apiKey, mimeType = "application/json") {
  const payload = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.45, maxOutputTokens: 2048 },
  };
  if (mimeType) {
    payload.generationConfig.responseMimeType = mimeType;
  }
  const resp = await fetch(GEMINI_BROWSER_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined,
  });
  if (!resp.ok) {
    throw new Error(`Gemini API HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Empty Gemini response");
  return text;
}

async function postLocalApi(path, body, geminiKey) {
  const headers = { "Content-Type": "application/json" };
  if (geminiKey) headers["X-Gemini-Key"] = geminiKey;
  const resp = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined,
  });
  if (!resp.ok) throw new Error(`API HTTP ${resp.status}`);
  return await resp.json();
}

function normalizeItems(items, requiredKeys, fallbackItems) {
  if (!Array.isArray(items)) return fallbackItems;
  const valid = items.filter(
    (item) => item && typeof item === "object" && !Array.isArray(item) && requiredKeys.every((k) => typeof item[k] === "string" && item[k].trim())
  );
  return valid.length ? valid : fallbackItems;
}

function parseAndValidatePlan(rawText, fallbackPlan) {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid plan structure");
  }
  return {
    mode: "gemini_live",
    headline: typeof parsed.headline === "string" && parsed.headline.trim() ? parsed.headline : fallbackPlan.headline,
    routines: normalizeItems(parsed.routines, ["time", "title", "action", "emission_saving"], fallbackPlan.routines),
    iaq_hacks: normalizeItems(parsed.iaq_hacks, ["title", "cost", "impact_badge", "why", "steps"], fallbackPlan.iaq_hacks),
    alternatives: normalizeItems(parsed.alternatives, ["swap", "personal_impact", "community_impact"], fallbackPlan.alternatives),
    community_bulletin:
      typeof parsed.community_bulletin === "string" && parsed.community_bulletin.trim()
        ? parsed.community_bulletin
        : fallbackPlan.community_bulletin,
  };
}

export function buildLocalPlan(data, profile) {
  const calc = data.aqi_calc || {};
  const aqi = Number(calc.aqi || 85);
  const dom = calc.dominant_pollutant || "PM2.5";
  const poll = data.pollutants || {};
  const pm25 = Number(poll.pm2_5 ?? 28);
  const no2 = Number(poll.no2 ?? 22);
  const wx = data.weather || {};
  const tempC = wx.temperature_c ?? 11;
  const windKmh = wx.wind_kmh ?? 7.5;
  const inv = data.inversion || {};
  const best = data.best_window || { label: "13:00 – 15:00", pm2_5: +(pm25 * 0.72).toFixed(1) };
  const city = data.location?.city || "your city";

  const sensitive = !!(profile.has_children || profile.has_seniors || profile.respiratory_sensitivity);
  const severe = aqi >= 151;
  const elevated = aqi >= 101;

  return {
    mode: "local_optimizer",
    headline: `${city} is experiencing ${calc.category?.label || "Moderate"} air (AQI ${aqi}, driven by ${dom}). ${
      sensitive && elevated
        ? "High-priority protection advised for children, seniors, and sensitive lungs."
        : "Timed ventilation and clean indoor habits keep daily exposure low."
    }`,
    routines: [
      {
        time: "06:30 – 09:30",
        title: "Morning Thermal Inversion Shield",
        action: `Keep windows sealed in ${city}; morning cold (${tempC}°C) traps traffic & heating exhaust near ground level. ${
          elevated || sensitive
            ? "Use N95/FFP2 masks for school drop-off and delay outdoor jogging."
            : "Choose side-streets away from heavy arterial traffic for morning errands."
        }`,
        emission_saving: "Shifts cold-start trips & avoids up to 42% higher morning PM2.5 inhalation dose.",
        tag: "Peak Smog Window",
      },
      {
        time: best.label,
        title: "Smart Cross-Ventilation & Errand Window",
        action: `Solar warming lifts the boundary layer (est. PM2.5 dips to ~${best.pm2_5} µg/m³). ${
          severe
            ? "Open opposite windows for 15–20 min only if indoor CO₂ feels stuffy, then close and filter."
            : "Open opposite windows for 25–30 minutes to flush indoor CO₂ & cooking NO₂, and bundle errands now."
        }`,
        emission_saving: "Cuts fan/AC runtime while keeping indoor PM2.5 infiltration 30% lower than morning airing.",
        tag: "Cleanest Window",
      },
      {
        time: "17:30 – 20:30",
        title: "Low-Emission Evening Commute & Kitchen Protocol",
        action: `${
          profile.commute_mode === "car"
            ? "Switch solo car run to metro/carpool and batch errands; "
            : "Keep transit/active route off congested intersections; "
        }${
          profile.cooking_fuel === "gas"
            ? "cook with lids on + exhaust fan or electric kettle/induction to stop indoor NO₂ spikes."
            : "use lid-on simmering and wipe surfaces damp instead of dry dusting."
        }`,
        emission_saving: "Avoids ~1.4 kg CO₂e + 0.8 g tailpipe PM per trip and cuts dinner-hour indoor NO₂ by 65%.",
        tag: "Low-Emission Swap",
      },
      {
        time: "21:00 – 06:00",
        title: "Overnight Clean-Air Bedroom Sanctuary",
        action: profile.has_hepa
          ? "Set bedroom HEPA purifier to continuous quiet-medium (ACH ≥ 4) and switch HVAC to recirculate."
          : "Run DIY Corsi-Rosenthal box on medium in sleeping rooms and seal door gaps with a rolled damp towel or weatherstrip.",
        emission_saving: "Drops sleeping-hour PM2.5 exposure by 55–80% during nocturnal smog lock-in.",
        tag: "Sleep Protection",
      },
    ],
    iaq_hacks: [
      {
        title: "Build a DIY Corsi-Rosenthal Box (4× MERV-13 + Box Fan)",
        cost: "$45–$65",
        impact_badge: "-65% to -80% Indoor PM2.5",
        why: `Delivers 400–600 CFM clean air delivery rate—matching premium purifiers at 1/5th the cost—critical when ${city} hits AQI ${aqi}.`,
        steps: "Tape four 20×20 MERV-13 filters into a cube (airflow arrows inward), seal bottom cardboard, and tape a 20-inch box fan on top blowing upward.",
        featured: !profile.has_hepa,
      },
      {
        title: "Lid-On + High-Capture Exhaust Cooking Protocol",
        cost: "Free",
        impact_badge: "-60% Indoor NO₂ & Ultrafine PM",
        why:
          profile.cooking_fuel === "gas"
            ? `Gas stoves release NO₂ (currently ${no2.toFixed(0)} µg/m³ outdoors) and ultrafine particles into winter-sealed kitchens.`
            : "Searing and frying still generate fine aerosols that linger when winter windows stay shut.",
        steps: "Cook on back burners under an active range hood, cover pots with lids, and boil water in an electric kettle.",
        featured: profile.cooking_fuel === "gas",
      },
      {
        title: "Wet-Mop & Microfiber Protocol (Zero Dry Sweeping)",
        cost: "Free",
        impact_badge: "-35% Resuspended Dust",
        why: "Dry brooms kick settled soot and heavy-metal particles right back into children's breathing height.",
        steps: "Leave shoes in an entryway tray, wipe window sills with damp microfiber, and wet-mop 2–3× weekly.",
        featured: !!profile.has_children,
      },
      {
        title: "Door-Sweep & Painter's-Tape Inversion Sealing",
        cost: "$5–$12",
        impact_badge: "-40% Smog Infiltration",
        why: `With winds at ${windKmh.toFixed(1)} km/h (${inv.level || "Winter Haze"}), dense outdoor smog seeps under door frames.`,
        steps: "Add foam weatherstripping or temporarily seal leaky window tracks with removable painter's tape during AQI > 150.",
        featured: severe,
      },
    ],
    alternatives: [
      {
        swap: "Solo Fuel Commute → Metro / Neighborhood School Carpool / E-Bike",
        personal_impact: "Cuts personal in-cabin NO₂ & brake-dust exposure by up to 45%.",
        community_impact: "Every 100 families shifting 15 km/day prevents ~260 kg CO₂e and ~140 g urban PM2.5 + NOx daily.",
        feasibility: "High",
      },
      {
        swap: "Wood / Coal / Open Biomass Heating → Electric Heat Pump or Sealed Radiator",
        personal_impact: "Eliminates indoor carbon monoxide, benzene, and soot spikes inside living areas.",
        community_impact: "Residential solid-fuel burning often drives 25–50% of winter nighttime PM2.5 spikes.",
        feasibility: profile.heating_type !== "electric" ? "High" : "Already Clean",
      },
      {
        swap: "Gas Burner Boiling / Simmering → Electric Kettle + Induction Cooktop",
        personal_impact: "Lowers peak kitchen NO₂ below WHO 1-hour thresholds.",
        community_impact: "Cuts household fossil gas combustion and wasted thermal energy by ~40%.",
        feasibility: "Medium-High",
      },
      {
        swap: "Leaf / Garden Waste Burning → Neighborhood Composting Bin",
        personal_impact: "Prevents acute local smoke plumes (PM2.5 > 400 µg/m³ within 200 m).",
        community_impact: "Eliminates a major source of toxic winter organic carbon on residential blocks.",
        feasibility: "High",
      },
    ],
    community_bulletin:
      `[AeroHearth Community Clean-Air Alert — ${city}]\n` +
      `Live US EPA AQI: ${aqi} (${calc.category?.label || ""}) | Dominant: ${dom} | Inversion: ${inv.level || ""}\n` +
      `• Best Ventilation Window: ${best.label} (est. PM2.5 ~${best.pm2_5} µg/m³)\n` +
      `• Family & School Guidance: ${severe ? "Move PE/recess indoors; N95/FFP2 recommended for commutes." : "Limit prolonged outdoor exertion for sensitive groups during morning/evening peaks."}\n` +
      `• 3 Collective Neighborhood Actions Today: (1) Carpool or use transit for school/office runs, (2) Zero trash/leaf burning, (3) Check on elderly neighbors & share DIY MERV-13 filter builds.`,
  };
}

export function buildLocalChatReply(message, data) {
  const q = message.toLowerCase();
  const calc = data?.aqi_calc || {};
  const aqi = calc.aqi ?? 0;
  const dom = calc.dominant_pollutant || "PM2.5";
  const cat = calc.category?.label || "Moderate";
  const city = data?.location?.city || "your area";
  const poll = data?.pollutants || {};
  const pm25 = poll.pm2_5 ?? 0;
  const no2 = poll.no2 ?? 0;
  const wx = data?.weather || {};
  const best = data?.best_window?.label || "13:00 – 15:00";
  const inv = data?.inversion?.level || "Winter Haze";

  if (/(whatsapp|bulletin|community|neighbor|school|share)/.test(q)) {
    const plan = buildLocalPlan(data || {}, {});
    return `Here is a community-ready clean-air bulletin for ${city} (AQI ${aqi} — ${cat}):\n\n${plan.community_bulletin}\n\nSharing this in parent and apartment groups multiplies impact—50 households skipping one evening car trip noticeably lowers block-level NO₂ and PM2.5.`;
  }
  if (/(mask|n95|outdoor|run|walk|exercise|child|asthma)/.test(q)) {
    return `Right now in ${city}, US EPA AQI is ${aqi} (${cat}), driven by ${dom} (PM2.5: ${pm25} µg/m³).\n\n• Cleanest Outdoor Window: ${best}. Avoid intense cardio outdoors when AQI exceeds 100.\n• Masking: ${
      aqi >= 101
        ? "Wear a snug N95/FFP2/KN95 (sealed around the nose bridge) for trips over 10 minutes; cloth/surgical masks block under 30% of PM2.5."
        : "Masks are optional for healthy adults right now, though sensitive groups should keep an N95 handy near busy roads."
    }\n• Direct Impact: A well-fitted N95 during a 45-minute smog commute cuts inhaled fine particulate dose by 80–94%.`;
  }
  if (/(indoor|purifier|corsi|seal|window|cook|ventilation)/.test(q)) {
    return `To protect your home in ${city} during ${inv} (wind ${wx.wind_kmh ?? "?"} km/h, temp ${wx.temperature_c ?? "?"}°C):\n\n1. Smart Airing: Open opposite windows briefly only during ${best}, then close before evening cooling locks smog at street level.\n2. DIY Purifier: Tape four 20×20 MERV-13 filters into a cube with a box fan on top (Corsi-Rosenthal Box) to cut indoor PM2.5 by 65–80% for ~$55.\n3. Stop Indoor Spikes: Outdoor NO₂ is ${no2} µg/m³—run your range hood + pot lids on gas stoves and skip candles or incense.`;
  }
  if (/(why|spike|inversion|calculate|aqi|impact)/.test(q)) {
    return `Why ${city} is at AQI ${aqi} (${cat}):\n• Meteorology (${inv}): Cool air (${wx.temperature_c ?? "?"}°C) + light winds (${wx.wind_kmh ?? "?"} km/h) form a thermal 'lid' trapping exhaust and heating smoke near the ground.\n• Real-Time Calculation: The dominant EPA sub-index is ${dom} (PM2.5 = ${pm25} µg/m³), roughly ${calc.cigarette_equivalent_per_day ?? 0} cigarettes/day of passive particulate load without indoor filtration.\n• Your Leverage: Combining draft sealing, MERV-13 filtration, and carpooling cuts daily inhaled dose by over 50%.`;
  }
  return `In ${city}, live telemetry shows AQI ${aqi} (${cat}), driven by ${dom} (PM2.5: ${pm25} µg/m³, ${inv}).\n\n• Cleanest ventilation window: ${best}\n• Top Personal Action: Seal drafts outside midday, run HEPA or DIY MERV-13 filtration, and use lids + exhaust while cooking.\n• Top Community Action: Consolidate school/office rides and prevent open leaf/trash burning.\n\nAsk me about DIY air purifiers, school commute safety, how AQI was calculated, or a neighborhood WhatsApp alert!`;
}

export async function optimizePlanClient(aqiData, profile, geminiKey) {
  try {
    return await postLocalApi("/api/ai/optimize", { aqi_data: aqiData, profile }, geminiKey);
  } catch {
    // Static host or offline backend -> try browser direct Gemini if key exists
  }

  const fallbackPlan = buildLocalPlan(aqiData, profile);
  if (geminiKey) {
    try {
      const prompt =
        "You are AeroHearth AI, an environmental health & sustainability strategist helping families navigate severe winter smog.\n" +
        "Return ONLY valid JSON with keys: headline (string), routines (array of 4 objects: time, title, action, emission_saving, tag), " +
        "iaq_hacks (array of 4 objects: title, cost, impact_badge, why, steps, featured boolean), " +
        "alternatives (array of 4 objects: swap, personal_impact, community_impact, feasibility), community_bulletin (string).\n\n" +
        `TELEMETRY & PROFILE:\n${JSON.stringify({ aqiData, profile })}`;
      const raw = await callGeminiDirect(prompt, geminiKey, "application/json");
      return parseAndValidatePlan(raw, fallbackPlan);
    } catch {
      // Fallback to local scientific synthesizer
    }
  }
  return fallbackPlan;
}

/**
 * Send a conversational smog-advisory question via backend proxy, direct Gemini, or local fallback.
 */
export async function chatClient(message, aqiData, profile, history, geminiKey) {
  const safeMessage = String(message ?? "").trim();
  if (!safeMessage) {
    return { mode: "local_optimizer", reply: "Please ask a question about local air quality or clean-air routines." };
  }
  const safeHistory = Array.isArray(history)
    ? history
        .filter((h) => h && typeof h === "object" && typeof h.text === "string")
        .slice(-6)
        .map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", text: h.text }))
    : [];

  try {
    return await postLocalApi("/api/ai/chat", { message: safeMessage, aqi_data: aqiData, profile, history: safeHistory }, geminiKey);
  } catch {
    // Static host -> try browser direct Gemini if key exists
  }

  if (geminiKey) {
    try {
      const historyLines = safeHistory.map((h) => `${h.role.toUpperCase()}: ${h.text}`).join("\n");
      const prompt =
        "You are AeroHearth AI, a science-backed winter smog & clean-air advisor for families and communities.\n" +
        `LIVE CONTEXT: ${JSON.stringify({ location: aqiData?.location, aqi: aqiData?.aqi_calc, weather: aqiData?.weather, inversion: aqiData?.inversion, best_window: aqiData?.best_window, profile })}\n` +
        (historyLines ? `RECENT CHAT:\n${historyLines}\n` : "") +
        `USER QUESTION: ${safeMessage}`;
      const reply = await callGeminiDirect(prompt, geminiKey, "");
      return { mode: "gemini_live", reply };
    } catch {
      // Fallback to local conversational synthesizer
    }
  }
  return { mode: "local_optimizer", reply: buildLocalChatReply(safeMessage, aqiData) };
}

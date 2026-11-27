"""GenAI-powered winter smog & indoor air quality advisory engine (Gemini API + smart local synthesizer)."""

from __future__ import annotations

import json
import os
import re
import urllib.request
from typing import Any


GEMINI_ENDPOINT = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    "gemini-2.5-flash:generateContent"
)


def _build_context_summary(aqi_data: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any]:
    return {
        "location": aqi_data.get("location", {}),
        "aqi": aqi_data.get("aqi_calc", {}).get("aqi", 0),
        "category": aqi_data.get("aqi_calc", {}).get("category", {}).get("label", "Moderate"),
        "dominant_pollutant": aqi_data.get("aqi_calc", {}).get("dominant_pollutant", "PM2.5"),
        "pollutants_ugm3": aqi_data.get("pollutants", {}),
        "weather": aqi_data.get("weather", {}),
        "inversion": aqi_data.get("inversion", {}),
        "best_ventilation_window": aqi_data.get("best_window", {}),
        "household_profile": profile,
    }


def _call_gemini(prompt: str, api_key: str, response_mime_type: str = "application/json") -> str:
    payload: dict[str, Any] = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.45,
            "maxOutputTokens": 2048,
        },
    }
    if response_mime_type:
        payload["generationConfig"]["responseMimeType"] = response_mime_type

    req = urllib.request.Request(
        GEMINI_ENDPOINT,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    candidates = data.get("candidates") or []
    if not candidates:
        raise ValueError("No candidates returned from Gemini API.")
    parts = candidates[0].get("content", {}).get("parts", [])
    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        raise ValueError("Empty text response from Gemini API.")
    return text


def _normalize_items(
    items: Any,
    required_keys: tuple[str, ...],
    fallback_items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Keep only valid dict items containing non-empty string values for required keys."""
    if not isinstance(items, list):
        return fallback_items
    valid = [
        item
        for item in items
        if isinstance(item, dict)
        and all(isinstance(item.get(k), str) and item.get(k, "").strip() for k in required_keys)
    ]
    return valid or fallback_items


def _parse_and_validate_plan(raw_text: str, fallback: dict[str, Any]) -> dict[str, Any]:
    """Parse Gemini JSON (stripping optional markdown fences) and backfill missing fields."""
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text.strip(), flags=re.IGNORECASE)
    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("Expected JSON object from Gemini response.")

    headline = parsed.get("headline")
    bulletin = parsed.get("community_bulletin")
    return {
        "mode": "gemini_live",
        "headline": headline if isinstance(headline, str) and headline.strip() else fallback["headline"],
        "routines": _normalize_items(
            parsed.get("routines"), ("time", "title", "action", "emission_saving"), fallback["routines"]
        ),
        "iaq_hacks": _normalize_items(
            parsed.get("iaq_hacks"), ("title", "cost", "impact_badge", "why", "steps"), fallback["iaq_hacks"]
        ),
        "alternatives": _normalize_items(
            parsed.get("alternatives"), ("swap", "personal_impact", "community_impact"), fallback["alternatives"]
        ),
        "community_bulletin": bulletin if isinstance(bulletin, str) and bulletin.strip() else fallback["community_bulletin"],
    }


def synthesize_local_plan(aqi_data: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any]:
    """Science-grounded local synthesis tailored to real-time AQI, inversion, and family lifestyle."""
    calc = aqi_data.get("aqi_calc", {})
    aqi = int(calc.get("aqi", 85))
    dominant = calc.get("dominant_pollutant", "PM2.5")
    pollutants = aqi_data.get("pollutants", {})
    pm25 = float(pollutants.get("pm2_5") or 28.0)
    no2 = float(pollutants.get("no2") or 22.0)
    weather = aqi_data.get("weather", {})
    temp_c = weather.get("temperature_c", 11.0)
    wind_kmh = weather.get("wind_kmh", 7.5)
    inversion = aqi_data.get("inversion", {})
    best_win = aqi_data.get("best_window") or {}
    best_label = best_win.get("label") or "13:00 – 15:00"
    best_pm25 = best_win.get("pm2_5", round(pm25 * 0.72, 1))
    city = aqi_data.get("location", {}).get("city", "your city")

    sensitive = bool(profile.get("has_children") or profile.get("has_seniors") or profile.get("respiratory_sensitivity"))
    has_hepa = bool(profile.get("has_hepa"))
    cooking = profile.get("cooking_fuel", "gas")
    heating = profile.get("heating_type", "gas_central")
    commute = profile.get("commute_mode", "car")
    community_mode = bool(profile.get("community_mode"))

    # Severity tier
    severe = aqi >= 151
    elevated = aqi >= 101

    routines = [
        {
            "time": "06:30 – 09:30",
            "title": "Morning Thermal Inversion Shield",
            "action": (
                f"Keep windows sealed in {city}; morning cold ({temp_c}°C) traps traffic & heating exhaust near ground level. "
                + ("Use N95/FFP2 masks for school drop-off and delay outdoor jogging." if elevated or sensitive else "Choose shaded side-streets away from arterial traffic for morning errands.")
            ),
            "emission_saving": "Shifts peak cold-start trips & avoids up to 42% higher morning PM2.5 inhalation dose.",
            "tag": "Peak Smog Window",
        },
        {
            "time": best_label,
            "title": "Smart Cross-Ventilation & Errand Window",
            "action": (
                f"Solar warming lifts the boundary layer (est. PM2.5 dips to ~{best_pm25} µg/m³). "
                + ("Open opposite windows for 15–20 min only if indoor CO₂ feels stuffy, then close and filter." if severe else "Open opposite windows for 25–30 minutes to flush indoor CO₂ & cooking NO₂, and bundle outdoor errands now.")
            ),
            "emission_saving": "Cuts mechanical AC/fan runtime while keeping indoor PM2.5 infiltration 30% lower than morning airing.",
            "tag": "Cleanest Window",
        },
        {
            "time": "17:30 – 20:30",
            "title": "Low-Emission Evening Commute & Kitchen Protocol",
            "action": (
                ("Switch solo car run to metro/carpool and batch errands; " if commute == "car" else "Keep transit/active route off congested intersections; ")
                + ("cook with lids on + exhaust fan or electric kettle/induction to stop indoor NO₂ spikes." if cooking == "gas" else "use lid-on simmering and wipe surfaces damp instead of dry dusting.")
            ),
            "emission_saving": "Avoids ~1.4 kg CO₂e + 0.8 g tailpipe PM per trip and prevents 65% of dinner-hour indoor NO₂ build-up.",
            "tag": "Low-Emission Swap",
        },
        {
            "time": "21:00 – 06:00",
            "title": "Overnight Clean-Air Bedroom Sanctuary",
            "action": (
                ("Run HEPA / DIY Corsi-Rosenthal box on medium in sleeping rooms and seal balcony/door gaps with a rolled damp towel or weatherstrip." if not has_hepa else "Set bedroom HEPA purifier to continuous quiet-medium (ACH ≥ 4) and switch HVAC to recirculate.")
            ),
            "emission_saving": "Drops sleeping-hour PM2.5 exposure by 55–80% during nocturnal smog lock-in.",
            "tag": "Sleep Protection",
        },
    ]

    iaq_hacks = [
        {
            "title": "Build a DIY Corsi-Rosenthal Box (4× MERV-13 + Box Fan)",
            "cost": "$45–$65",
            "impact_badge": "-65% to -80% Indoor PM2.5",
            "why": f"Delivers 400–600 CFM clean air delivery rate—matching premium purifiers at 1/5th the cost—critical when {city} hits AQI {aqi}.",
            "steps": "Tape four 20×20 MERV-13 filters into a cube with airflow arrows pointing inward, seal bottom cardboard, and tape a 20-inch box fan on top blowing upward.",
            "featured": not has_hepa,
        },
        {
            "title": "Lid-On + High-Capture Exhaust Cooking Protocol",
            "cost": "Free",
            "impact_badge": f"-60% Indoor NO₂ & Ultrafine PM",
            "why": f"Gas stoves release NO₂ (currently {no2:.0f} µg/m³ outdoors) and ultrafine particles directly into winter-sealed kitchens." if cooking == "gas" else "Searing/frying still generates fine aerosols that linger when winter windows stay shut.",
            "steps": "Always cook on back burners under an active range hood (or crack a kitchen window 2 cm during searing), cover pots with lids, and boil water in an electric kettle.",
            "featured": cooking == "gas",
        },
        {
            "title": "Wet-Mop & Microfiber Protocol (Zero Dry Sweeping)",
            "cost": "Free",
            "impact_badge": "-35% Resuspended Dust",
            "why": "Dry brooms and vacuuming without HEPA kick settled heavy-metal & soot particles right back into children's breathing height.",
            "steps": "Leave shoes in an entryway tray, wipe sills with damp microfiber cloths, and wet-mop floors 2–3× weekly.",
            "featured": bool(profile.get("has_children")),
        },
        {
            "title": "Door-Sweep & Painter's-Tape Inversion Sealing",
            "cost": "$5–$12",
            "impact_badge": "-40% Smog Infiltration",
            "why": f"With winds at {wind_kmh:.1f} km/h ({inversion.get('level', 'Winter Haze')}), cold dense outdoor smog seeps under door frames via stack effect.",
            "steps": "Install foam weatherstripping or temporarily seal unused leaky window tracks with removable painter's tape during AQI > 150 alerts.",
            "featured": severe,
        },
    ]

    alternatives = [
        {
            "swap": "Solo Fuel Commute → Metro / Neighborhood School Carpool / E-Bike",
            "personal_impact": "Cuts personal in-cabin NO₂ & brake-dust exposure by up to 45% when avoiding bumper-to-bumper corridors.",
            "community_impact": "Every 100 families shifting 15 km/day prevents ~260 kg CO₂e and ~140 g direct urban PM2.5 + NOx daily.",
            "feasibility": "High",
        },
        {
            "swap": "Wood / Coal / Open Biomass Heating → Electric Heat Pump or Sealed Electric Radiator",
            "personal_impact": "Eliminates indoor carbon monoxide, benzene, and soot spikes inside living areas.",
            "community_impact": "Residential solid-fuel burning often drives 25–50% of winter nighttime PM2.5 spikes in valley cities.",
            "feasibility": "High" if heating != "electric" else "Already Clean",
        },
        {
            "swap": "Gas Burner Boiling / Simmering → Electric Kettle + Induction Cooktop",
            "personal_impact": "Lowers peak kitchen NO₂ below WHO 1-hour thresholds, protecting developing pediatric lungs.",
            "community_impact": "Reduces household fossil gas combustion and cuts wasted thermal energy by ~40%.",
            "feasibility": "Medium-High",
        },
        {
            "swap": "Leaf / Garden Waste Burning → Neighborhood Composting Bin",
            "personal_impact": "Prevents acute local smoke plumes (PM2.5 > 400 µg/m³ within 200 m).",
            "community_impact": "Eliminates one of the highest-toxicity sources of winter organic carbon & dioxins on neighborhood blocks.",
            "feasibility": "High",
        },
    ]

    headline = (
        f"{city} is experiencing {calc.get('category', {}).get('label', 'Moderate')} air (AQI {aqi}, driven by {dominant}). "
        + ("High-priority protection advised for children, seniors, and sensitive lungs." if sensitive and elevated else "Timed ventilation and clean indoor habits keep daily exposure low.")
    )

    bulletin = (
        f"[AeroHearth Community Clean-Air Alert — {city}]\n"
        f"Live US EPA AQI: {aqi} ({calc.get('category', {}).get('label', '')}) | Dominant: {dominant} | Inversion: {inversion.get('level', '')}\n"
        f"• Best Ventilation Window: {best_label} (est. PM2.5 ~{best_pm25} µg/m³)\n"
        f"• Family & School Guidance: {'Move PE/recess indoors; N95/FFP2 recommended for commutes.' if severe else 'Limit strenuous outdoor exertion for sensitive groups during morning/evening peaks.'}\n"
        f"• 3 Collective Neighborhood Actions Today: (1) Carpool or use transit for school/office runs, (2) Zero trash/leaf burning & report open fires, (3) Check on elderly neighbors & share DIY MERV-13 filter builds."
    )

    return {
        "mode": "local_optimizer",
        "headline": headline,
        "routines": routines,
        "iaq_hacks": iaq_hacks,
        "alternatives": alternatives,
        "community_bulletin": bulletin,
        "community_mode": community_mode,
    }


def optimize_with_ai(aqi_data: dict[str, Any], profile: dict[str, Any], api_key: str | None = None) -> dict[str, Any]:
    """Generate a personalized winter-smog action plan via Gemini 2.5 Flash or local fallback."""
    fallback = synthesize_local_plan(aqi_data, profile)
    key = (api_key or os.environ.get("GEMINI_API_KEY") or "").strip()
    if not key:
        return fallback

    context = _build_context_summary(aqi_data, profile)
    prompt = (
        "You are AeroHearth AI, an expert environmental health scientist and community sustainability strategist "
        "helping families and neighborhoods navigate severe winter smog and urban air pollution.\n"
        "Given the real-time location telemetry and household profile JSON below, return ONLY valid JSON matching this exact schema:\n"
        "{\n"
        '  "headline": "concise 1-2 sentence personalized assessment naming the city, AQI, dominant pollutant, and core priority",\n'
        '  "routines": [{"time": "HH:MM – HH:MM", "title": "...", "action": "...", "emission_saving": "...", "tag": "..."}],\n'
        '  "iaq_hacks": [{"title": "...", "cost": "...", "impact_badge": "...", "why": "...", "steps": "...", "featured": true}],\n'
        '  "alternatives": [{"swap": "...", "personal_impact": "...", "community_impact": "...", "feasibility": "High|Medium"}],\n'
        '  "community_bulletin": "ready-to-share short WhatsApp/neighborhood advisory with bullet points"\n'
        "}\n"
        "Provide 4 time-ordered routines (incorporating best_ventilation_window), 4 IAQ hacks, and 4 sustainable alternatives.\n"
        "Be specific to the real-time pollutant levels, weather inversion risk, and household details.\n\n"
        f"INPUT TELEMETRY & PROFILE:\n{json.dumps(context, ensure_ascii=False)}"
    )

    try:
        raw = _call_gemini(prompt, key, response_mime_type="application/json")
        return _parse_and_validate_plan(raw, fallback)
    except Exception:
        fallback["gemini_error"] = "Gemini API unavailable; using local synthesizer."
        return fallback


def chat_with_ai(
    message: str,
    aqi_data: dict[str, Any],
    profile: dict[str, Any],
    history: list[dict[str, str]] | None = None,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Answer a clean-air question via Gemini 2.5 Flash or local scientific fallback."""
    safe_message = str(message or "").strip()
    if not safe_message:
        return {"mode": "local_optimizer", "reply": "Please ask a question about local air quality or clean-air routines."}

    key = (api_key or os.environ.get("GEMINI_API_KEY") or "").strip()
    context = _build_context_summary(aqi_data, profile)

    if key:
        safe_history = [
            item
            for item in (history if isinstance(history, list) else [])[-6:]
            if isinstance(item, dict) and isinstance(item.get("text"), str)
        ]
        history_text = "".join(
            f"{('ASSISTANT' if item.get('role') == 'assistant' else 'USER')}: {item['text']}\n"
            for item in safe_history
        )

        prompt = (
            "You are AeroHearth AI, a compassionate, science-backed winter smog & clean-air advisor for families and communities.\n"
            "Use the real-time telemetry below to answer clearly, practically, and concisely. Quantify health & emission impacts whenever possible.\n\n"
            f"LIVE CONTEXT:\n{json.dumps(context, ensure_ascii=False)}\n\n"
            f"RECENT CHAT:\n{history_text}\n"
            f"USER QUESTION: {safe_message}"
        )
        try:
            reply = _call_gemini(prompt, key, response_mime_type="")
            return {"mode": "gemini_live", "reply": reply}
        except Exception:
            local = _local_chat_reply(safe_message, aqi_data, profile)
            local["gemini_error"] = "Gemini API unavailable; using local synthesizer."
            return local

    return _local_chat_reply(safe_message, aqi_data, profile)


def _local_chat_reply(message: str, aqi_data: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any]:
    q = message.lower()
    calc = aqi_data.get("aqi_calc", {})
    aqi = calc.get("aqi", 0)
    dom = calc.get("dominant_pollutant", "PM2.5")
    cat = calc.get("category", {}).get("label", "Moderate")
    city = aqi_data.get("location", {}).get("city", "your area")
    poll = aqi_data.get("pollutants", {})
    pm25 = poll.get("pm2_5", 0)
    no2 = poll.get("no2", 0)
    weather = aqi_data.get("weather", {})
    best = aqi_data.get("best_window", {}).get("label", "13:00 – 15:00")
    inv = aqi_data.get("inversion", {}).get("level", "Winter Haze")

    if any(k in q for k in ("whatsapp", "bulletin", "community", "neighbor", "school", "share")):
        plan = synthesize_local_plan(aqi_data, profile)
        reply = (
            f"Here is a community-ready clean-air bulletin for **{city}** (AQI {aqi} — {cat}):\n\n"
            f"{plan['community_bulletin']}\n\n"
            "Sharing this in school parent groups and apartment chats multiplies impact—if just 50 households skip one evening car trip and avoid trash burning, local evening PM spikes drop noticeably."
        )
    elif any(k in q for k in ("mask", "n95", "outdoor", "run", "walk", "exercise", "child", "asthma")):
        reply = (
            f"Right now in **{city}**, US EPA AQI is **{aqi} ({cat})** with **{dom}** as the primary driver (PM2.5: {pm25} µg/m³).\n\n"
            f"• **Outdoor Timing:** Your cleanest window today is **{best}**. Avoid heavy outdoor cardio when AQI exceeds 100.\n"
            f"• **Masking:** {'Wear a well-fitted N95/FFP2/KN95 (zero gap around the nose bridge) for any trip over 10 minutes; cloth or surgical masks block <30% of PM2.5.' if aqi >= 101 else 'Masks are optional for healthy adults right now, though sensitive individuals should keep an N95 handy near busy roads.'}\n"
            "• **Direct Impact:** Wearing a sealed N95 during a 45-minute commute in high smog cuts inhaled fine particulate dose by **80–94%**."
        )
    elif any(k in q for k in ("indoor", "purifier", "corsi", "seal", "window", "cook", "ventilation")):
        reply = (
            f"To protect your home in **{city}** during **{inv}** (winds {weather.get('wind_kmh', '?')} km/h, temp {weather.get('temperature_c', '?')}°C):\n\n"
            f"1. **Ventilate Smart:** Open windows briefly only during **{best}**, then shut them before evening cooling locks smog at street level.\n"
            "2. **DIY Air Cleaner:** Tape four 20×20 MERV-13 filters into a cube with a box fan on top (Corsi-Rosenthal Box) — it scrubs indoor PM2.5 by **65–80%** for ~$55.\n"
            f"3. **Stop Indoor Sources:** Current outdoor NO₂ is {no2} µg/m³; always run your range hood + pot lids when cooking on gas, and skip candles/incense."
        )
    elif any(k in q for k in ("why", "spike", "inversion", "calculate", "aqi", "impact")):
        cigs = calc.get("cigarette_equivalent_per_day", 0)
        reply = (
            f"**Why {city} is at AQI {aqi} ({cat}):**\n"
            f"• **Meteorology ({inv}):** Cold air ({weather.get('temperature_c', '?')}°C) + low winds ({weather.get('wind_kmh', '?')} km/h) create a thermal 'lid' that traps traffic exhaust, heating smoke, and road dust near the ground.\n"
            f"• **Real-Time Calculation:** The highest EPA sub-index is **{dom}** (PM2.5 = {pm25} µg/m³), which equals roughly **{cigs} cigarettes/day** of passive particulate load without indoor filtration.\n"
            "• **Your Leverage:** Switching one short combustion trip to transit/carpool + sealing drafts + using a MERV-13 filter cuts your family's daily inhaled dose by more than half."
        )
    else:
        reply = (
            f"In **{city}**, live conditions show **AQI {aqi} ({cat})**, driven by **{dom}** (PM2.5: {pm25} µg/m³, {inv}).\n\n"
            f"• **Best fresh-air window:** {best}\n"
            "• **Top Personal Action:** Keep windows closed outside midday, run filtration (HEPA or DIY MERV-13 box), and cook with lids + exhaust.\n"
            "• **Top Community Action:** Consolidate school/office rides and shift away from solid-fuel or open burning.\n\n"
            "Ask me about **indoor DIY purifiers**, **school commute safety**, **how today's AQI was calculated**, or **drafting a neighborhood alert**!"
        )

    return {"mode": "local_optimizer", "reply": reply}

"""Official US EPA AQI calculation engine and winter smog meteorological analytics."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


# US EPA 2024 updated PM2.5 breakpoints + standard EPA breakpoints for PM10, O3, NO2, SO2, CO.
# Units:
# - PM2.5: ug/m3 (truncated to 0.1)
# - PM10: ug/m3 (truncated to integer)
# - O3 (8h): ppb (or ug/m3 converted: 1 ppb O3 ≈ 1.96 ug/m3 at 25C; Open-Meteo returns ug/m3)
# - NO2 (1h): ppb (1 ppb NO2 ≈ 1.88 ug/m3)
# - SO2 (1h): ppb (1 ppb SO2 ≈ 2.62 ug/m3)
# - CO (8h): ppm (1 ppm CO ≈ 1145 ug/m3)

PM25_BREAKPOINTS = [
    (0.0, 9.0, 0, 50),
    (9.1, 35.4, 51, 100),
    (35.5, 55.4, 101, 150),
    (55.5, 125.4, 151, 200),
    (125.5, 225.4, 201, 300),
    (225.5, 325.4, 301, 400),
    (325.5, 500.4, 401, 500),
]

PM10_BREAKPOINTS = [
    (0, 54, 0, 50),
    (55, 154, 51, 100),
    (155, 254, 101, 150),
    (255, 354, 151, 200),
    (355, 424, 201, 300),
    (425, 504, 301, 400),
    (505, 604, 401, 500),
]

O3_8H_PPB_BREAKPOINTS = [
    (0, 54, 0, 50),
    (55, 70, 51, 100),
    (71, 85, 101, 150),
    (86, 105, 151, 200),
    (106, 200, 201, 300),
]

NO2_1H_PPB_BREAKPOINTS = [
    (0, 53, 0, 50),
    (54, 100, 51, 100),
    (101, 360, 101, 150),
    (361, 649, 151, 200),
    (650, 1249, 201, 300),
    (1250, 1649, 301, 400),
    (1650, 2049, 401, 500),
]

SO2_1H_PPB_BREAKPOINTS = [
    (0, 35, 0, 50),
    (36, 75, 51, 100),
    (76, 185, 101, 150),
    (186, 304, 151, 200),
    (305, 604, 201, 300),
    (605, 804, 301, 400),
    (805, 1004, 401, 500),
]

CO_PPM_BREAKPOINTS = [
    (0.0, 4.4, 0, 50),
    (4.5, 9.4, 51, 100),
    (9.5, 12.4, 101, 150),
    (12.5, 15.4, 151, 200),
    (15.5, 30.4, 201, 300),
    (30.5, 40.4, 301, 400),
    (40.5, 50.4, 401, 500),
]


AQI_CATEGORIES = [
    (0, 50, "Good", "#10b981", "Clean air; ideal for full natural ventilation and outdoor activity."),
    (51, 100, "Moderate", "#f59e0b", "Acceptable air; sensitive respiratory groups should monitor symptoms."),
    (101, 150, "Unhealthy for Sensitive Groups", "#f97316", "Children, seniors, and asthma/heart patients should limit prolonged outdoor exertion."),
    (151, 200, "Unhealthy", "#ef4444", "Everyone may begin experiencing respiratory irritation; wear N95/FFP2 outdoors."),
    (201, 300, "Very Unhealthy", "#a855f7", "Health alert: winter smog accumulation severe. Seal drafts and run indoor filtration."),
    (301, 500, "Hazardous", "#be123c", "Emergency conditions: avoid outdoor exposure, suspend outdoor exercise, and run high-CADR filtration."),
]


def _linear_aqi(conc: float, breakpoints: list[tuple[float, float, int, int]]) -> tuple[int, dict[str, Any]]:
    if conc < 0:
        conc = 0.0
    for c_low, c_high, i_low, i_high in breakpoints:
        if c_low <= conc <= c_high:
            aqi = round(((i_high - i_low) / (c_high - c_low)) * (conc - c_low) + i_low)
            return int(aqi), {
                "c_low": c_low,
                "c_high": c_high,
                "i_low": i_low,
                "i_high": i_high,
                "concentration_used": conc,
            }
    # Above upper bound: extrapolate linearly from top bracket
    c_low, c_high, i_low, i_high = breakpoints[-1]
    aqi = round(((i_high - i_low) / (c_high - c_low)) * (conc - c_low) + i_low)
    return min(max(int(aqi), 500), 999), {
        "c_low": c_low,
        "c_high": c_high,
        "i_low": i_low,
        "i_high": i_high,
        "concentration_used": conc,
        "extrapolated": True,
    }


def category_for_aqi(aqi: int) -> dict[str, str]:
    for low, high, label, color, summary in AQI_CATEGORIES:
        if low <= aqi <= high:
            return {"label": label, "color": color, "summary": summary}
    return {
        "label": "Hazardous (Extreme)",
        "color": "#881337",
        "summary": "Beyond standard scale (>500): stay indoors with continuous filtration and N95 protection if going outside.",
    }


def calculate_aqi_from_pollutants(
    pm2_5_ugm3: float | None = None,
    pm10_ugm3: float | None = None,
    no2_ugm3: float | None = None,
    so2_ugm3: float | None = None,
    o3_ugm3: float | None = None,
    co_ugm3: float | None = None,
) -> dict[str, Any]:
    """Calculate US EPA AQI from raw pollutant concentrations (ug/m3)."""
    sub_indices: list[dict[str, Any]] = []

    if pm2_5_ugm3 is not None:
        c = int(pm2_5_ugm3 * 10) / 10.0  # EPA truncation to 0.1 ug/m3
        aqi_val, meta = _linear_aqi(c, PM25_BREAKPOINTS)
        sub_indices.append({
            "pollutant": "PM2.5",
            "label": "Fine Particulate Matter",
            "raw_ugm3": round(pm2_5_ugm3, 1),
            "converted_value": c,
            "unit": "µg/m³",
            "sub_aqi": aqi_val,
            "formula": meta,
        })

    if pm10_ugm3 is not None:
        c = int(pm10_ugm3)  # EPA truncation to integer
        aqi_val, meta = _linear_aqi(c, PM10_BREAKPOINTS)
        sub_indices.append({
            "pollutant": "PM10",
            "label": "Coarse Particulate Matter",
            "raw_ugm3": round(pm10_ugm3, 1),
            "converted_value": c,
            "unit": "µg/m³",
            "sub_aqi": aqi_val,
            "formula": meta,
        })

    if o3_ugm3 is not None:
        ppb = int(o3_ugm3 / 1.96)
        aqi_val, meta = _linear_aqi(ppb, O3_8H_PPB_BREAKPOINTS)
        sub_indices.append({
            "pollutant": "O3",
            "label": "Ground-Level Ozone",
            "raw_ugm3": round(o3_ugm3, 1),
            "converted_value": ppb,
            "unit": "ppb",
            "sub_aqi": aqi_val,
            "formula": meta,
        })

    if no2_ugm3 is not None:
        ppb = int(no2_ugm3 / 1.88)
        aqi_val, meta = _linear_aqi(ppb, NO2_1H_PPB_BREAKPOINTS)
        sub_indices.append({
            "pollutant": "NO2",
            "label": "Nitrogen Dioxide",
            "raw_ugm3": round(no2_ugm3, 1),
            "converted_value": ppb,
            "unit": "ppb",
            "sub_aqi": aqi_val,
            "formula": meta,
        })

    if so2_ugm3 is not None:
        ppb = int(so2_ugm3 / 2.62)
        aqi_val, meta = _linear_aqi(ppb, SO2_1H_PPB_BREAKPOINTS)
        sub_indices.append({
            "pollutant": "SO2",
            "label": "Sulfur Dioxide",
            "raw_ugm3": round(so2_ugm3, 1),
            "converted_value": ppb,
            "unit": "ppb",
            "sub_aqi": aqi_val,
            "formula": meta,
        })

    if co_ugm3 is not None:
        ppm = round(co_ugm3 / 1145.0, 1)
        aqi_val, meta = _linear_aqi(ppm, CO_PPM_BREAKPOINTS)
        sub_indices.append({
            "pollutant": "CO",
            "label": "Carbon Monoxide",
            "raw_ugm3": round(co_ugm3, 1),
            "converted_value": ppm,
            "unit": "ppm",
            "sub_aqi": aqi_val,
            "formula": meta,
        })

    if not sub_indices:
        return {
            "aqi": 0,
            "dominant_pollutant": "N/A",
            "category": category_for_aqi(0),
            "sub_indices": [],
        }

    dominant = max(sub_indices, key=lambda x: x["sub_aqi"])
    overall_aqi = dominant["sub_aqi"]
    return {
        "aqi": overall_aqi,
        "dominant_pollutant": dominant["pollutant"],
        "dominant_label": dominant["label"],
        "category": category_for_aqi(overall_aqi),
        "sub_indices": sub_indices,
        "cigarette_equivalent_per_day": round((pm2_5_ugm3 or 0.0) / 22.0, 2),
    }


def assess_winter_inversion_risk(
    temp_c: float | None,
    wind_kmh: float | None,
    humidity_pct: float | None,
    pm2_5_ugm3: float | None,
) -> dict[str, Any]:
    """Estimate winter thermal inversion severity from surface meteorology."""
    score = 0
    reasons: list[str] = []
    t = temp_c if temp_c is not None else 12.0
    w = wind_kmh if wind_kmh is not None else 8.0
    h = humidity_pct if humidity_pct is not None else 60.0
    pm = pm2_5_ugm3 if pm2_5_ugm3 is not None else 25.0

    if w < 6:
        score += 35
        reasons.append(f"Stagnant surface winds ({w:.1f} km/h) prevent pollutant dispersion.")
    elif w < 12:
        score += 20
        reasons.append(f"Light winds ({w:.1f} km/h) limit vertical mixing.")

    if t <= 12:
        score += 25
        reasons.append(f"Cold air ({t:.1f}°C) promotes nocturnal surface radiative inversion.")
    elif t <= 18:
        score += 12
        reasons.append(f"Cool conditions ({t:.1f}°C) tighten the shallow boundary layer.")

    if h >= 72:
        score += 20
        reasons.append(f"High humidity ({h:.0f}%) accelerates secondary aerosol swelling & haze.")
    elif h >= 55:
        score += 10

    if pm >= 55:
        score += 20
        reasons.append(f"Elevated PM2.5 ({pm:.1f} µg/m³) signals trapped urban emissions.")

    score = min(score, 100)
    if score >= 70:
        level = "Severe Inversion Trap"
    elif score >= 45:
        level = "Moderate Smog Lid"
    else:
        level = "Good Dispersion"

    return {
        "score": score,
        "level": level,
        "reasons": reasons or ["Active wind mixing helps clear surface particulates."],
    }

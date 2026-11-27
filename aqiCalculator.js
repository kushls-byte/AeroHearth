// Client-side mirror of official US EPA AQI calculator + Open-Meteo direct fallback
// Ensures real-time AQI calculation works even in static-hosted competition demos.

export const PM25_BREAKPOINTS = [
  [0.0, 9.0, 0, 50],
  [9.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 125.4, 151, 200],
  [125.5, 225.4, 201, 300],
  [225.5, 325.4, 301, 400],
  [325.5, 500.4, 401, 500],
];

export const PM10_BREAKPOINTS = [
  [0, 54, 0, 50],
  [55, 154, 51, 100],
  [155, 254, 101, 150],
  [255, 354, 151, 200],
  [355, 424, 201, 300],
  [425, 504, 301, 400],
  [505, 604, 401, 500],
];

export const O3_BREAKPOINTS = [
  [0, 54, 0, 50],
  [55, 70, 51, 100],
  [71, 85, 101, 150],
  [86, 105, 151, 200],
  [106, 200, 201, 300],
];

export const NO2_BREAKPOINTS = [
  [0, 53, 0, 50],
  [54, 100, 51, 100],
  [101, 360, 101, 150],
  [361, 649, 151, 200],
  [650, 1249, 201, 300],
  [1250, 1649, 301, 400],
  [1650, 2049, 401, 500],
];

export const SO2_BREAKPOINTS = [
  [0, 35, 0, 50],
  [36, 75, 51, 100],
  [76, 185, 101, 150],
  [186, 304, 151, 200],
  [305, 604, 201, 300],
  [605, 804, 301, 400],
  [805, 1004, 401, 500],
];

export const CO_BREAKPOINTS = [
  [0.0, 4.4, 0, 50],
  [4.5, 9.4, 51, 100],
  [9.5, 12.4, 101, 150],
  [12.5, 15.4, 151, 200],
  [15.5, 30.4, 201, 300],
  [30.5, 40.4, 301, 400],
  [40.5, 50.4, 401, 500],
];

export const AQI_CATEGORIES = [
  [0, 50, "Good", "#34d399", "Clean air; ideal for full natural ventilation and outdoor activity."],
  [51, 100, "Moderate", "#fbbf24", "Acceptable air; sensitive respiratory groups should monitor symptoms."],
  [101, 150, "Unhealthy for Sensitive Groups", "#fb923c", "Children, seniors, and asthma/heart patients should limit prolonged outdoor exertion."],
  [151, 200, "Unhealthy", "#f87171", "Everyone may begin experiencing respiratory irritation; wear N95/FFP2 outdoors."],
  [201, 300, "Very Unhealthy", "#c084fc", "Health alert: winter smog accumulation severe. Seal drafts and run indoor filtration."],
  [301, 500, "Hazardous", "#fb7185", "Emergency conditions: avoid outdoor exposure, suspend outdoor exercise, and run high-CADR filtration."],
];

function linearAqi(conc, breakpoints) {
  const val = Math.max(0, conc);
  for (const [cLow, cHigh, iLow, iHigh] of breakpoints) {
    if (val >= cLow && val <= cHigh) {
      const aqi = Math.round(((iHigh - iLow) / (cHigh - cLow)) * (val - cLow) + iLow);
      return {
        aqi,
        formula: { c_low: cLow, c_high: cHigh, i_low: iLow, i_high: iHigh, concentration_used: val },
      };
    }
  }
  const [cLow, cHigh, iLow, iHigh] = breakpoints[breakpoints.length - 1];
  const aqi = Math.min(999, Math.max(500, Math.round(((iHigh - iLow) / (cHigh - cLow)) * (val - cLow) + iLow)));
  return {
    aqi,
    formula: { c_low: cLow, c_high: cHigh, i_low: iLow, i_high: iHigh, concentration_used: val, extrapolated: true },
  };
}

export function categoryForAqi(aqi) {
  for (const [low, high, label, color, summary] of AQI_CATEGORIES) {
    if (aqi >= low && aqi <= high) return { label, color, summary };
  }
  return {
    label: "Hazardous (Extreme)",
    color: "#881337",
    summary: "Beyond standard scale (>500): stay indoors with continuous filtration and N95 protection outside.",
  };
}

const POLLUTANT_SPECS = [
  {
    key: "pm2_5",
    pollutant: "PM2.5",
    label: "Fine Particulate Matter",
    unit: "µg/m³",
    breakpoints: PM25_BREAKPOINTS,
    convert: (v) => Math.floor(v * 10) / 10,
  },
  {
    key: "pm10",
    pollutant: "PM10",
    label: "Coarse Particulate Matter",
    unit: "µg/m³",
    breakpoints: PM10_BREAKPOINTS,
    convert: (v) => Math.floor(v),
  },
  {
    key: "o3",
    pollutant: "O3",
    label: "Ground-Level Ozone",
    unit: "ppb",
    breakpoints: O3_BREAKPOINTS,
    convert: (v) => Math.floor(v / 1.96),
  },
  {
    key: "no2",
    pollutant: "NO2",
    label: "Nitrogen Dioxide",
    unit: "ppb",
    breakpoints: NO2_BREAKPOINTS,
    convert: (v) => Math.floor(v / 1.88),
  },
  {
    key: "so2",
    pollutant: "SO2",
    label: "Sulfur Dioxide",
    unit: "ppb",
    breakpoints: SO2_BREAKPOINTS,
    convert: (v) => Math.floor(v / 2.62),
  },
  {
    key: "co",
    pollutant: "CO",
    label: "Carbon Monoxide",
    unit: "ppm",
    breakpoints: CO_BREAKPOINTS,
    convert: (v) => +(v / 1145).toFixed(1),
  },
];

/**
 * Compute US EPA AQI and pollutant sub-indices from raw concentrations (µg/m³).
 * @param {Record<string, number | null | undefined>} p
 */
export function calculateAqiFromPollutants(p = {}) {
  const subs = [];
  for (const spec of POLLUTANT_SPECS) {
    const raw = p[spec.key];
    if (raw == null || !Number.isFinite(Number(raw))) continue;
    const clamped = Math.max(0, Number(raw));
    const converted = spec.convert(clamped);
    const res = linearAqi(converted, spec.breakpoints);
    subs.push({
      pollutant: spec.pollutant,
      label: spec.label,
      raw_ugm3: +clamped.toFixed(1),
      converted_value: converted,
      unit: spec.unit,
      sub_aqi: res.aqi,
      formula: res.formula,
    });
  }

  if (!subs.length) {
    return {
      aqi: 0,
      dominant_pollutant: "N/A",
      dominant_label: "N/A",
      category: categoryForAqi(0),
      sub_indices: [],
      cigarette_equivalent_per_day: 0,
    };
  }
  const dom = subs.reduce((a, b) => (b.sub_aqi > a.sub_aqi ? b : a), subs[0]);
  const pm25Safe = Number.isFinite(Number(p.pm2_5)) ? Math.max(0, Number(p.pm2_5)) : 0;
  return {
    aqi: dom.sub_aqi,
    dominant_pollutant: dom.pollutant,
    dominant_label: dom.label,
    category: categoryForAqi(dom.sub_aqi),
    sub_indices: subs,
    cigarette_equivalent_per_day: +(pm25Safe / 22).toFixed(2),
  };
}

export function assessWinterInversionRisk(tempC, windKmh, humidityPct, pm25) {
  let score = 0;
  const reasons = [];
  const t = tempC ?? 12;
  const w = windKmh ?? 8;
  const h = humidityPct ?? 60;
  const pm = pm25 ?? 25;

  if (w < 6) {
    score += 35;
    reasons.push(`Stagnant surface winds (${w.toFixed(1)} km/h) prevent pollutant dispersion.`);
  } else if (w < 12) {
    score += 20;
    reasons.push(`Light winds (${w.toFixed(1)} km/h) limit vertical mixing.`);
  }
  if (t <= 12) {
    score += 25;
    reasons.push(`Cold air (${t.toFixed(1)}°C) promotes nocturnal surface radiative inversion.`);
  } else if (t <= 18) {
    score += 12;
    reasons.push(`Cool conditions (${t.toFixed(1)}°C) tighten the shallow boundary layer.`);
  }
  if (h >= 72) {
    score += 20;
    reasons.push(`High humidity (${Math.round(h)}%) accelerates secondary aerosol swelling & haze.`);
  } else if (h >= 55) {
    score += 10;
  }
  if (pm >= 55) {
    score += 20;
    reasons.push(`Elevated PM2.5 (${pm.toFixed(1)} µg/m³) signals trapped urban emissions.`);
  }
  score = Math.min(score, 100);
  const level = score >= 70 ? "Severe Inversion Trap" : score >= 45 ? "Moderate Smog Lid" : "Good Dispersion";
  return {
    score,
    level,
    reasons: reasons.length ? reasons : ["Active wind mixing helps clear surface particulates."],
  };
}

export async function fetchOpenMeteoDirect(lat, lon, cityName, country = "", signal = null) {
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLon) || numLat < -90 || numLat > 90 || numLon < -180 || numLon > 180) {
    throw new Error("Invalid coordinates.");
  }

  const aqParams = new URLSearchParams({
    latitude: numLat.toFixed(4),
    longitude: numLon.toFixed(4),
    current: "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,us_aqi,european_aqi",
    hourly: "pm2_5,pm10,nitrogen_dioxide,us_aqi",
    forecast_days: "2",
    timezone: "auto",
  });
  const wxParams = new URLSearchParams({
    latitude: numLat.toFixed(4),
    longitude: numLon.toFixed(4),
    current: "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code",
    forecast_days: "2",
    timezone: "auto",
  });
  const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?${aqParams}`;
  const wxUrl = `https://api.open-meteo.com/v1/forecast?${wxParams}`;

  const timeoutSignal = AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined;
  const fetchSignal = signal && timeoutSignal && AbortSignal.any
    ? AbortSignal.any([signal, timeoutSignal])
    : (signal || timeoutSignal);

  const [aqResp, wxResp] = await Promise.all([
    fetch(aqUrl, { signal: fetchSignal }),
    fetch(wxUrl, { signal: fetchSignal }),
  ]);
  if (!aqResp.ok || !wxResp.ok) {
    throw new Error("Live Open-Meteo telemetry unavailable.");
  }
  const aq = await aqResp.json();
  const wx = await wxResp.json();
  const curAq = aq.current || {};
  const curWx = wx.current || {};

  const pollutants = {
    pm2_5: curAq.pm2_5,
    pm10: curAq.pm10,
    no2: curAq.nitrogen_dioxide,
    so2: curAq.sulphur_dioxide,
    o3: curAq.ozone,
    co: curAq.carbon_monoxide,
  };
  const aqi_calc = calculateAqiFromPollutants(pollutants);
  const weather = {
    temperature_c: curWx.temperature_2m,
    humidity_pct: curWx.relative_humidity_2m,
    wind_kmh: curWx.wind_speed_10m,
    timezone: aq.timezone || "UTC",
    observed_at: curAq.time,
  };
  const inversion = assessWinterInversionRisk(
    weather.temperature_c,
    weather.wind_kmh,
    weather.humidity_pct,
    pollutants.pm2_5
  );

  const times = (aq.hourly?.time || []).slice(0, 24);
  const pmSeries = (aq.hourly?.pm2_5 || []).slice(0, 24);
  const aqiSeries = (aq.hourly?.us_aqi || []).slice(0, 24);
  const forecast_24h = times.map((t, idx) => ({
    time: t,
    hour: t.includes("T") ? t.split("T")[1].slice(0, 5) : t,
    pm2_5: pmSeries[idx] ?? null,
    us_aqi: aqiSeries[idx] ?? null,
  }));

  const valid = forecast_24h.filter((h) => h.pm2_5 != null);
  let best_window = { label: "13:00 – 15:00", pm2_5: pollutants.pm2_5 || 0 };
  if (valid.length >= 3) {
    let bestAvg = Infinity;
    for (let i = 0; i < valid.length - 1; i++) {
      const avg = (valid[i].pm2_5 + valid[i + 1].pm2_5) / 2;
      if (avg < bestAvg) {
        bestAvg = avg;
        best_window = { label: `${valid[i].hour} – ${valid[i + 1].hour}`, pm2_5: +avg.toFixed(1) };
      }
    }
  }

  return {
    source: "open-meteo-browser-direct",
    location: { city: cityName || `${lat.toFixed(2)}, ${lon.toFixed(2)}`, country, lat, lon },
    pollutants,
    provider_reported: { us_aqi: curAq.us_aqi, european_aqi: curAq.european_aqi },
    aqi_calc,
    weather,
    inversion,
    forecast_24h,
    best_window,
  };
}

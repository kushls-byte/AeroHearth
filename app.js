import { fetchOpenMeteoDirect } from "./aqiCalculator.js";
import { CURATED_CITIES } from "./cities.js";
import { chatClient, optimizePlanClient } from "./aiClient.js";

const FALLBACK_CITIES = CURATED_CITIES;

const SUSTAINABLE_SWAPS = [
  {
    id: "carpool",
    title: "Swap Solo Fuel Commute → Metro / Neighborhood Carpool",
    desc: "Eliminates cold-start winter exhaust spikes when catalytic converters are cold.",
    exposureDropPct: 14,
    pmGramsPerDay: 1.4,
    co2KgPerMonth: 68,
    defaultActive: true,
  },
  {
    id: "corsi",
    title: "Deploy DIY Corsi-Rosenthal MERV-13 Cube in Living/Bedrooms",
    desc: "Scrubs 65–80% of infiltrated outdoor PM2.5 at ~1/5th the cost of commercial units.",
    exposureDropPct: 42,
    pmGramsPerDay: 0.0,
    co2KgPerMonth: 4,
    defaultActive: true,
  },
  {
    id: "induction",
    title: "Use Electric Kettle + Induction / Lid-On Exhaust Cooking",
    desc: "Prevents indoor NO₂ and ultrafine aerosol spikes when winter windows are shut.",
    exposureDropPct: 16,
    pmGramsPerDay: 0.6,
    co2KgPerMonth: 22,
    defaultActive: false,
  },
  {
    id: "clean_heat",
    title: "Avoid Wood/Coal/Trash Burning → Clean Electric Heating & Composting",
    desc: "Eliminates hyper-local smoke plumes that drive nocturnal PM2.5 inversions.",
    exposureDropPct: 18,
    pmGramsPerDay: 12.5,
    co2KgPerMonth: 115,
    defaultActive: false,
  },
];

const state = {
  cities: [...FALLBACK_CITIES],
  remoteResults: [],
  currentCity: FALLBACK_CITIES[0],
  aqiData: null,
  plan: null,
  chatHistory: [],
  geminiKey: sessionStorage.getItem("aerohearth_gemini_key") || "",
  activeSwaps: new Set(SUSTAINABLE_SWAPS.filter((s) => s.defaultActive).map((s) => s.id)),
  communityHouseholds: 50,
  profile: {
    has_children: true,
    has_seniors: false,
    respiratory_sensitivity: true,
    has_hepa: false,
    heating_type: "gas_central",
    cooking_fuel: "gas",
    commute_mode: "car",
    community_mode: false,
  },
};

const els = {
  locationModal: document.getElementById("locationModal"),
  grantLocationBtn: document.getElementById("grantLocationBtn"),
  skipLocationBtn: document.getElementById("skipLocationBtn"),
  locateMeBtn: document.getElementById("locateMeBtn"),
  aiSettingsModal: document.getElementById("aiSettingsModal"),
  openAiSettingsBtn: document.getElementById("openAiSettingsBtn"),
  closeAiModalBtn: document.getElementById("closeAiModalBtn"),
  geminiKeyInput: document.getElementById("geminiKeyInput"),
  saveGeminiKeyBtn: document.getElementById("saveGeminiKeyBtn"),
  clearGeminiKeyBtn: document.getElementById("clearGeminiKeyBtn"),
  aiModeBadge: document.getElementById("aiModeBadge"),
  cityTriggerBtn: document.getElementById("cityTriggerBtn"),
  cityDropdown: document.getElementById("cityDropdown"),
  citySearchInput: document.getElementById("citySearchInput"),
  cityList: document.getElementById("cityList"),
  selectedCityLabel: document.getElementById("selectedCityLabel"),
  locationStatusText: document.getElementById("locationStatusText"),
  telemetryTimestamp: document.getElementById("telemetryTimestamp"),
  heroCityHeading: document.getElementById("heroCityHeading"),
  aqiCategoryPill: document.getElementById("aqiCategoryPill"),
  gaugeProgressCircle: document.getElementById("gaugeProgressCircle"),
  aqiValueDisplay: document.getElementById("aqiValueDisplay"),
  dominantPollutantVal: document.getElementById("dominantPollutantVal"),
  inversionRiskVal: document.getElementById("inversionRiskVal"),
  bestWindowVal: document.getElementById("bestWindowVal"),
  cigEquivVal: document.getElementById("cigEquivVal"),
  aqiSummaryText: document.getElementById("aqiSummaryText"),
  wxTemp: document.getElementById("wxTemp"),
  wxHumidity: document.getElementById("wxHumidity"),
  wxWind: document.getElementById("wxWind"),
  providerAqi: document.getElementById("providerAqi"),
  dataSourceTag: document.getElementById("dataSourceTag"),
  toggleFormulaBtn: document.getElementById("toggleFormulaBtn"),
  formulaDrawer: document.getElementById("formulaDrawer"),
  formulaBreakdownContent: document.getElementById("formulaBreakdownContent"),
  pollutantGrid: document.getElementById("pollutantGrid"),
  forecastChartWrap: document.getElementById("forecastChartWrap"),
  inversionReasons: document.getElementById("inversionReasons"),
  familyModeBtn: document.getElementById("familyModeBtn"),
  communityModeBtn: document.getElementById("communityModeBtn"),
  heatingSelect: document.getElementById("heatingSelect"),
  cookingSelect: document.getElementById("cookingSelect"),
  commuteSelect: document.getElementById("commuteSelect"),
  optimizeAiBtn: document.getElementById("optimizeAiBtn"),
  aiHeadlineText: document.getElementById("aiHeadlineText"),
  routinesTimeline: document.getElementById("routinesTimeline"),
  iaqHacksGrid: document.getElementById("iaqHacksGrid"),
  sustainableSwapsList: document.getElementById("sustainableSwapsList"),
  aiAlternativesGrid: document.getElementById("aiAlternativesGrid"),
  communityBulletinText: document.getElementById("communityBulletinText"),
  copyBulletinBtn: document.getElementById("copyBulletinBtn"),
  roomAreaSlider: document.getElementById("roomAreaSlider"),
  roomAreaVal: document.getElementById("roomAreaVal"),
  fanSpeedSelect: document.getElementById("fanSpeedSelect"),
  fanSpeedLabel: document.getElementById("fanSpeedLabel"),
  achOutput: document.getElementById("achOutput"),
  indoorPmOutput: document.getElementById("indoorPmOutput"),
  pmDropOutput: document.getElementById("pmDropOutput"),
  communityScaleSlider: document.getElementById("communityScaleSlider"),
  communityCountLabel: document.getElementById("communityCountLabel"),
  simExposureDrop: document.getElementById("simExposureDrop"),
  simUgSaved: document.getElementById("simUgSaved"),
  simPmPrevented: document.getElementById("simPmPrevented"),
  simCo2Saved: document.getElementById("simCo2Saved"),
  simScaleLabel: document.getElementById("simScaleLabel"),
  chatMessages: document.getElementById("chatMessages"),
  chatForm: document.getElementById("chatForm"),
  chatInput: document.getElementById("chatInput"),
  sendChatBtn: document.getElementById("sendChatBtn"),
  chatContextSubtitle: document.getElementById("chatContextSubtitle"),
  installPwaBtn: document.getElementById("installPwaBtn"),
  printReportBtn: document.getElementById("printReportBtn"),
};

let lastFocusedBeforeModal = null;
let locationAbortController = null;
let locationRequestSeq = 0;
let geocodeAbortController = null;
let geocodeTimer = null;
let planRequestSeq = 0;

/**
 * Fetch JSON with optional AbortSignal and timeout protection.
 */
async function fetchJson(url, signal = null, timeoutMs = 8000) {
  const timeoutSignal = AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
  const combinedSignal =
    signal && timeoutSignal && AbortSignal.any
      ? AbortSignal.any([signal, timeoutSignal])
      : signal || timeoutSignal;
  const resp = await fetch(url, { signal: combinedSignal });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return await resp.json();
}

function setBackgroundInert(isInert) {
  for (const tag of ["header", "main", "footer"]) {
    const el = document.querySelector(tag);
    if (el) el.inert = isInert;
  }
}

function openModal(modalEl, focusTarget) {
  lastFocusedBeforeModal = document.activeElement;
  modalEl.classList.remove("hidden");
  setBackgroundInert(true);
  if (focusTarget) focusTarget.focus();
}

function closeModal(modalEl) {
  modalEl.classList.add("hidden");
  const anyOpen = !els.locationModal.classList.contains("hidden") || !els.aiSettingsModal.classList.contains("hidden");
  setBackgroundInert(anyOpen);
  if (!anyOpen && lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === "function") {
    lastFocusedBeforeModal.focus();
    lastFocusedBeforeModal = null;
  }
}

function updateAiBadge(mode) {
  if (state.geminiKey || mode === "gemini_live") {
    els.aiModeBadge.textContent = "✦ Gemini Live AI";
    els.aiModeBadge.classList.add("live");
  } else {
    els.aiModeBadge.textContent = "Local AI Synthesizer";
    els.aiModeBadge.classList.remove("live");
  }
}

async function loadCities() {
  try {
    const data = await fetchJson("/api/cities", null, 4000);
    if (Array.isArray(data.cities) && data.cities.length) {
      state.cities = data.cities;
    }
  } catch {
    // Keep FALLBACK_CITIES
  }
  renderCityList("");
}

async function fetchGeocodeResults(query, signal) {
  try {
    const d = await fetchJson(`/api/geocode?q=${encodeURIComponent(query)}`, signal, 6000);
    if (Array.isArray(d.results) && d.results.length) return d.results;
  } catch (err) {
    if (err?.name === "AbortError") throw err;
  }

  const params = new URLSearchParams({ name: query, count: "10", language: "en", format: "json" });
  const direct = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`, signal, 6000);
  return (direct.results || []).map((r) => ({
    name: r.name || "",
    country: r.country || "",
    region: r.admin1 || "",
    lat: r.latitude,
    lon: r.longitude,
  }));
}

function handleCitySearch(query) {
  renderCityList(query);
  clearTimeout(geocodeTimer);
  if (geocodeAbortController) geocodeAbortController.abort();

  const trimmed = query.trim();
  if (trimmed.length < 2) {
    state.remoteResults = [];
    return;
  }

  geocodeTimer = setTimeout(async () => {
    geocodeAbortController = new AbortController();
    const { signal } = geocodeAbortController;
    try {
      state.remoteResults = await fetchGeocodeResults(trimmed, signal);
      renderCityList(trimmed);
    } catch {
      // Aborted or offline -> curated list remains shown
    }
  }, 280);
}

function renderCityList(query) {
  const q = query.trim().toLowerCase();
  const curated = state.cities.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.country.toLowerCase().includes(q) ||
      (c.region || "").toLowerCase().includes(q)
  );

  const seen = new Set(curated.map((c) => `${c.name.toLowerCase()}|${c.country.toLowerCase()}`));
  const merged = [...curated.slice(0, 60)];
  for (const r of state.remoteResults) {
    const key = `${(r.name || "").toLowerCase()}|${(r.country || "").toLowerCase()}`;
    if (!seen.has(key) && r.lat != null && r.lon != null) {
      merged.push({ ...r, isGlobalLookup: true });
      seen.add(key);
    }
  }

  els.cityList.innerHTML = "";
  if (!merged.length) {
    els.cityList.innerHTML = `<div class="city-option" role="status"><small>No matching city found. Try another spelling.</small></div>`;
    return;
  }

  for (const city of merged) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "city-option";
    btn.setAttribute("role", "option");
    btn.innerHTML = `
      <div>
        <div><strong>${escapeHtml(city.name)}</strong>, ${escapeHtml(city.country || "")}</div>
        <small>${escapeHtml(city.region || "Global")}</small>
      </div>
      <span class="city-tag">${city.isGlobalLookup ? "Global Live" : "Curated"}</span>
    `;
    btn.addEventListener("click", () => {
      els.cityDropdown.classList.add("hidden");
      els.cityTriggerBtn.setAttribute("aria-expanded", "false");
      selectLocation(city.lat, city.lon, city.name, city.country, "City Dropdown");
    });
    els.cityList.appendChild(btn);
  }
}

async function reverseGeocode(lat, lon) {
  try {
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      localityLanguage: "en",
    });
    const data = await fetchJson(`https://api.bigdatacloud.net/data/reverse-geocode-client?${params}`, null, 6000);
    const city = data.city || data.locality || data.principalSubdivision || "";
    const country = data.countryName || "";
    if (city) return { city, country };
  } catch {
    // fallback to coordinate label
  }
  return { city: `Detected Location (${lat.toFixed(2)}, ${lon.toFixed(2)})`, country: "" };
}

function requestUserLocation() {
  if (!("geolocation" in navigator)) {
    els.locationStatusText.textContent = "Browser geolocation is unavailable. Please choose a city from the dropdown.";
    closeModal(els.locationModal);
    selectLocation(28.6139, 77.2090, "New Delhi", "India", "Default City");
    return;
  }

  els.locationStatusText.textContent = "Requesting device location permission...";
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      closeModal(els.locationModal);
      const { latitude, longitude } = pos.coords;
      els.locationStatusText.textContent = `GPS locked (${latitude.toFixed(3)}, ${longitude.toFixed(3)}). Resolving neighborhood & scanning live AQI...`;
      const geo = await reverseGeocode(latitude, longitude);
      await selectLocation(latitude, longitude, geo.city, geo.country, "GPS Permission Granted");
    },
    (err) => {
      closeModal(els.locationModal);
      els.locationStatusText.textContent = `Location access declined (${err.message}). Showing selected city—choose any city from the dropdown.`;
      if (!state.aqiData) {
        selectLocation(28.6139, 77.2090, "New Delhi", "India", "Fallback Selection");
      }
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

async function selectLocation(lat, lon, cityName, country = "", sourceLabel = "Selected") {
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLon)) return;

  if (locationAbortController) locationAbortController.abort();
  locationAbortController = new AbortController();
  const reqId = ++locationRequestSeq;

  state.currentCity = { name: cityName, country, lat: numLat, lon: numLon };
  els.selectedCityLabel.textContent = country ? `${cityName}, ${country}` : cityName;
  els.locationStatusText.textContent = `Calculating real-time AQI for ${cityName} (${sourceLabel})...`;

  try {
    let data = null;
    try {
      const resp = await fetch(
        `/api/aqi?lat=${numLat}&lon=${numLon}&city=${encodeURIComponent(cityName)}&country=${encodeURIComponent(country)}`,
        { signal: locationAbortController.signal }
      );
      if (resp.ok) data = await resp.json();
    } catch (err) {
      if (err?.name === "AbortError") return;
      // Fallback to direct browser fetch
    }
    if (!data || data.error) {
      data = await fetchOpenMeteoDirect(numLat, numLon, cityName, country, locationAbortController.signal);
    }
    if (reqId !== locationRequestSeq) return;

    state.aqiData = data;
    renderTelemetry(data);
    await runAiOptimization();
    if (reqId !== locationRequestSeq) return;
    els.locationStatusText.textContent = `Live telemetry active for ${data.location.city}${data.location.country ? ", " + data.location.country : ""} · Method: ${sourceLabel}`;
  } catch (err) {
    if (err?.name === "AbortError") return;
    els.locationStatusText.textContent = `Could not reach live Open-Meteo sensors (${err.message}).`;
  }
}

function renderTelemetry(data) {
  const calc = data?.aqi_calc || {};
  const category = calc.category || { label: "Unknown", color: "#34d399", summary: "" };
  const aqi = Number(calc.aqi) || 0;
  document.documentElement.style.setProperty("--aqi-color", category.color || "#34d399");

  const loc = data?.location || {};
  const weather = data?.weather || {};
  const inversion = data?.inversion || { level: "Unknown", score: 0, reasons: [] };
  const bestWin = data?.best_window || { label: "--", pm2_5: 0 };

  const cityTitle = loc.country ? `${loc.city}, ${loc.country}` : (loc.city || "Selected Location");
  els.heroCityHeading.textContent = cityTitle;
  els.aqiCategoryPill.textContent = category.label;
  els.aqiValueDisplay.textContent = aqi;
  els.dominantPollutantVal.textContent = `${calc.dominant_pollutant || "N/A"} (${calc.dominant_label || "N/A"})`;
  els.inversionRiskVal.textContent = `${inversion.level} (${inversion.score}/100)`;
  els.bestWindowVal.textContent = `${bestWin.label} (~${bestWin.pm2_5} µg/m³)`;
  els.cigEquivVal.textContent = `${calc.cigarette_equivalent_per_day ?? 0} cig/day`;
  els.aqiSummaryText.textContent = category.summary || "";

  // Radial gauge animation (circumference = 2 * pi * 76 = 477.52)
  const pct = Math.min(aqi / 350, 1);
  els.gaugeProgressCircle.style.strokeDashoffset = (477.52 * (1 - pct)).toFixed(1);

  els.wxTemp.textContent = weather.temperature_c != null ? `${weather.temperature_c}°C` : "--";
  els.wxHumidity.textContent = weather.humidity_pct != null ? `${weather.humidity_pct}%` : "--";
  els.wxWind.textContent = weather.wind_kmh != null ? `${weather.wind_kmh} km/h` : "--";
  els.providerAqi.textContent = data.provider_reported?.us_aqi ?? "--";
  els.telemetryTimestamp.textContent = weather.observed_at ? `Observed: ${weather.observed_at}` : "";
  els.dataSourceTag.textContent = data.source === "open-meteo-realtime" ? "Open-Meteo + EPA Engine" : "Open-Meteo Direct";
  els.chatContextSubtitle.textContent = `Synced to ${cityTitle} · AQI ${aqi}`;

  // Pollutant Grid + Formula Drawer
  els.pollutantGrid.innerHTML = "";
  els.formulaBreakdownContent.innerHTML = "";
  for (const sub of calc.sub_indices || []) {
    const subAqi = Number(sub.sub_aqi) || 0;
    const subColor = subAqi > 150 ? "#f87171" : subAqi > 100 ? "#fb923c" : subAqi > 50 ? "#fbbf24" : "#34d399";
    const fillPct = Math.min(100, Math.round((subAqi / 300) * 100));
    const tile = document.createElement("div");
    tile.className = "pollutant-tile";
    tile.innerHTML = `
      <div class="pollutant-top">
        <span class="pollutant-name">${escapeHtml(sub.pollutant)}</span>
        <span class="pollutant-subaqi" style="color:${subColor}">AQI ${subAqi}</span>
      </div>
      <div class="pollutant-val">${Number(sub.raw_ugm3) || 0} <small class="muted">µg/m³</small></div>
      <div class="pollutant-bar" aria-hidden="true"><div class="pollutant-bar-fill" style="width:${fillPct}%;background:${subColor}"></div></div>
    `;
    els.pollutantGrid.appendChild(tile);

    const f = sub.formula;
    const row = document.createElement("div");
    row.className = "mono";
    row.innerHTML = `<strong>${escapeHtml(sub.pollutant)}</strong>: C=${Number(f.concentration_used)} ${escapeHtml(sub.unit)} in [${Number(f.c_low)}, ${Number(f.c_high)}] → I=[${Number(f.i_low)}, ${Number(f.i_high)}] ⇒ <strong>Sub-AQI ${subAqi}</strong>`;
    els.formulaBreakdownContent.appendChild(row);
  }

  renderForecastChart(data.forecast_24h, data.best_window);

  els.inversionReasons.innerHTML = data.inversion.reasons
    .map((r) => `<span class="inversion-pill">⚠ ${escapeHtml(r)}</span>`)
    .join("");

  updateCorsiCalculator();
  updateImpactSimulator();
}

function renderForecastChart(series, bestWindow) {
  const valid = (series || []).filter((d) => d.pm2_5 != null);
  if (!valid.length) {
    els.forecastChartWrap.innerHTML = `<p class="muted small">24-hour forecast series unavailable.</p>`;
    return;
  }

  const w = 560;
  const h = 128;
  const padX = 24;
  const padY = 18;
  const maxVal = Math.max(40, ...valid.map((d) => d.pm2_5)) * 1.12;
  const stepX = (w - padX * 2) / Math.max(1, valid.length - 1);

  const pts = valid.map((d, i) => {
    const x = padX + i * stepX;
    const y = h - padY - ((d.pm2_5 / maxVal) * (h - padY * 2));
    return { x, y, ...d };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${h - padY} L ${pts[0].x.toFixed(1)} ${h - padY} Z`;

  // Highlight best ventilation window only when matched in the series
  const startHour = (bestWindow?.label || "").split("–")[0]?.trim();
  const matchedIdx = pts.findIndex((p) => p.hour === startHour);
  const winW = Math.max(stepX * 2, 28);
  const bestWindowHighlight =
    matchedIdx >= 0
      ? `<rect x="${pts[matchedIdx].x.toFixed(1)}" y="${padY - 4}" width="${winW.toFixed(1)}" height="${h - padY * 2 + 4}" rx="6" fill="rgba(52,211,153,0.18)" stroke="rgba(52,211,153,0.5)" stroke-dasharray="3 3" />`
      : "";

  const labels = [0, 6, 12, 18, pts.length - 1]
    .filter((idx, i, arr) => idx < pts.length && arr.indexOf(idx) === i)
    .map((idx) => `<text x="${pts[idx].x.toFixed(1)}" y="${h - 3}" fill="#93b4bc" font-size="10" text-anchor="middle">${escapeHtml(pts[idx].hour)}</text>`)
    .join("");

  const chartDesc = `Next 24-hour PM2.5 forecast chart. Peak ${Math.round(maxVal / 1.12)} µg/m³. Cleanest ventilation window: ${bestWindow?.label || "midday"}.`;

  els.forecastChartWrap.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="126" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(chartDesc)}">
      <defs>
        <linearGradient id="pmGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--aqi-color)" stop-opacity="0.42" />
          <stop offset="100%" stop-color="var(--aqi-color)" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${bestWindowHighlight}
      <path d="${areaPath}" fill="url(#pmGrad)" />
      <path d="${linePath}" fill="none" stroke="var(--aqi-color)" stroke-width="2.5" />
      ${pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.5" fill="#ecf6f7"><title>${escapeHtml(p.hour)}: ${Number(p.pm2_5)} µg/m³ PM2.5</title></circle>`).join("")}
      <text x="${padX}" y="12" fill="#93b4bc" font-size="10">Peak: ${Math.round(maxVal / 1.12)} µg/m³</text>
      ${labels}
    </svg>
  `;
}

async function runAiOptimization() {
  if (!state.aqiData) return;
  const reqId = ++planRequestSeq;
  els.optimizeAiBtn.disabled = true;
  els.optimizeAiBtn.textContent = "✦ Optimizing...";

  try {
    const plan = await optimizePlanClient(state.aqiData, state.profile, state.geminiKey);
    if (reqId !== planRequestSeq) return;
    state.plan = plan;
    updateAiBadge(plan.mode);
    renderPlan(plan);
  } finally {
    if (reqId === planRequestSeq) {
      els.optimizeAiBtn.disabled = false;
      els.optimizeAiBtn.textContent = "✦ Optimize My Plan with GenAI";
    }
  }
}

function renderPlan(plan) {
  if (!plan || typeof plan !== "object") return;
  els.aiHeadlineText.textContent = plan.headline || "";

  els.routinesTimeline.innerHTML = (plan.routines || [])
    .filter(Boolean)
    .map(
      (r) => `
      <div class="routine-item">
        <div class="routine-top">
          <span class="routine-time mono">${escapeHtml(r.time)}</span>
          <span class="routine-tag">${escapeHtml(r.tag || "Daily Routine")}</span>
        </div>
        <h3>${escapeHtml(r.title)}</h3>
        <p>${escapeHtml(r.action)}</p>
        <div class="saving-line">✦ Direct Impact: ${escapeHtml(r.emission_saving)}</div>
      </div>`
    )
    .join("");

  els.iaqHacksGrid.innerHTML = (plan.iaq_hacks || [])
    .filter(Boolean)
    .map(
      (h) => `
      <div class="hack-card ${h.featured ? "featured" : ""}">
        <div class="hack-badges">
          <span class="hack-impact">${escapeHtml(h.impact_badge)}</span>
          <span class="hack-cost">${escapeHtml(h.cost)}</span>
        </div>
        <h4>${escapeHtml(h.title)}</h4>
        <p>${escapeHtml(h.why)}</p>
        <div class="hack-steps"><strong>How:</strong> ${escapeHtml(h.steps)}</div>
      </div>`
    )
    .join("");

  els.aiAlternativesGrid.innerHTML = (plan.alternatives || [])
    .filter(Boolean)
    .map(
      (a) => `
      <div class="hack-card">
        <div class="hack-badges">
          <span class="hack-impact">Feasibility: ${escapeHtml(a.feasibility || "High")}</span>
        </div>
        <h4>${escapeHtml(a.swap)}</h4>
        <p><strong>Personal Health:</strong> ${escapeHtml(a.personal_impact)}</p>
        <div class="hack-steps"><strong>Community Impact:</strong> ${escapeHtml(a.community_impact)}</div>
      </div>`
    )
    .join("");

  els.communityBulletinText.textContent = plan.community_bulletin || "";
}

function updateCorsiCalculator() {
  const area = Number(els.roomAreaSlider.value) || 220;
  const cfm = Number(els.fanSpeedSelect.value) || 450;
  const ceilingFt = 9;
  const volCuFt = Math.max(1, area * ceilingFt);
  const ach = (cfm * 60) / volCuFt;
  const dropFactor = Math.min(0.84, 0.45 + ach * 0.045);
  const outdoorPm = state.aqiData?.pollutants?.pm2_5 ?? 45;
  const estIndoor = Math.max(3, outdoorPm * 0.65 * (1 - dropFactor));

  els.roomAreaVal.textContent = area;
  const selectedOpt = els.fanSpeedSelect.options[els.fanSpeedSelect.selectedIndex];
  els.fanSpeedLabel.textContent = selectedOpt ? selectedOpt.text : `${cfm} CFM`;
  els.achOutput.textContent = `${ach.toFixed(1)} ACH`;
  els.indoorPmOutput.textContent = `${estIndoor.toFixed(1)} µg/m³`;
  els.pmDropOutput.textContent = `-${Math.round(dropFactor * 100)}%`;
}

function renderSwapsList() {
  els.sustainableSwapsList.innerHTML = SUSTAINABLE_SWAPS.map((s) => {
    const active = state.activeSwaps.has(s.id);
    return `
      <button type="button" class="swap-row ${active ? "active" : ""}" data-swap-id="${s.id}" aria-pressed="${active}">
        <div>
          <h4>${escapeHtml(s.title)}</h4>
          <p>${escapeHtml(s.desc)}</p>
          <div class="swap-metrics">-${s.exposureDropPct}% personal exposure · ${s.pmGramsPerDay} g/day soot avoided · ${s.co2KgPerMonth} kg CO₂e/mo</div>
        </div>
        <span class="switch-pill">${active ? "✓ Active" : "+ Enable"}</span>
      </button>`;
  }).join("");
}

function updateImpactSimulator() {
  const n = state.communityHouseholds;
  els.communityCountLabel.textContent = n;
  els.simScaleLabel.textContent = `Scaled for ${n} participating household${n > 1 ? "s" : ""}`;

  let expDrop = 0;
  let pmDay = 0;
  let co2Mo = 0;
  for (const s of SUSTAINABLE_SWAPS) {
    if (state.activeSwaps.has(s.id)) {
      expDrop += s.exposureDropPct;
      pmDay += s.pmGramsPerDay;
      co2Mo += s.co2KgPerMonth;
    }
  }
  expDrop = Math.min(82, expDrop);
  const outdoorPm = state.aqiData?.pollutants?.pm2_5 ?? 45;
  const ugSaved = (outdoorPm * (expDrop / 100)).toFixed(1);

  els.simExposureDrop.textContent = `-${expDrop}%`;
  els.simUgSaved.textContent = `~${ugSaved} µg/m³ less PM2.5 inhaled daily`;
  els.simPmPrevented.textContent = `${(pmDay * n).toFixed(1)} g/day`;
  els.simCo2Saved.textContent = `${Math.round(co2Mo * n).toLocaleString()} kg/mo`;
}

async function sendChatMessage(text) {
  const q = text.trim();
  if (!q) return;
  appendChatMsg("user", "You", q);
  els.chatInput.value = "";
  els.sendChatBtn.disabled = true;

  const typingNode = appendChatMsg("ai", "AeroHearth AI", "Analyzing live air telemetry...");
  try {
    const replyData = await chatClient(
      q,
      state.aqiData || {},
      state.profile,
      state.chatHistory.slice(-6),
      state.geminiKey
    );
    const reply = replyData.reply;
    if (replyData?.mode) updateAiBadge(replyData.mode);
    typingNode.querySelector("p").textContent = reply;
    state.chatHistory.push({ role: "user", text: q }, { role: "assistant", text: reply });
  } catch (err) {
    typingNode.querySelector("p").textContent = `Unable to generate reply (${err.message}).`;
  } finally {
    els.sendChatBtn.disabled = false;
  }
}

function appendChatMsg(kind, sender, text) {
  const div = document.createElement("div");
  div.className = `msg ${kind === "user" ? "msg-user" : "msg-ai"}`;
  div.innerHTML = `<strong>${escapeHtml(sender)}</strong><p></p>`;
  div.querySelector("p").textContent = text;
  els.chatMessages.appendChild(div);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  return div;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function activateTab(btn) {
  const tabs = Array.from(document.querySelectorAll(".tab-btn"));
  tabs.forEach((b) => {
    const isSelected = b === btn;
    b.classList.toggle("active", isSelected);
    b.setAttribute("aria-selected", String(isSelected));
    b.setAttribute("tabindex", isSelected ? "0" : "-1");
    const panel = document.getElementById(`tab-${b.dataset.tab}`);
    if (panel) {
      panel.classList.toggle("active", isSelected);
      panel.hidden = !isSelected;
    }
  });
}

function skipLocationPrompt() {
  closeModal(els.locationModal);
  els.cityDropdown.classList.remove("hidden");
  els.cityTriggerBtn.setAttribute("aria-expanded", "true");
  els.citySearchInput.focus();
  selectLocation(28.6139, 77.2090, "New Delhi", "India", "Initial Selection");
}

function setViewMode(isCommunity) {
  state.profile.community_mode = isCommunity;
  els.familyModeBtn.classList.toggle("active", !isCommunity);
  els.familyModeBtn.setAttribute("aria-pressed", String(!isCommunity));
  els.communityModeBtn.classList.toggle("active", isCommunity);
  els.communityModeBtn.setAttribute("aria-pressed", String(isCommunity));
  if (isCommunity) activateTab(document.getElementById("tab-btn-community"));
  runAiOptimization();
}

function applyGeminiKey(rawKey) {
  state.geminiKey = rawKey.trim();
  if (state.geminiKey) sessionStorage.setItem("aerohearth_gemini_key", state.geminiKey);
  else sessionStorage.removeItem("aerohearth_gemini_key");
  els.geminiKeyInput.value = state.geminiKey;
  closeModal(els.aiSettingsModal);
  updateAiBadge(state.geminiKey ? "gemini_live" : "local_optimizer");
  runAiOptimization();
}

function wireLocationControls() {
  els.grantLocationBtn.addEventListener("click", requestUserLocation);
  els.locateMeBtn.addEventListener("click", requestUserLocation);
  els.skipLocationBtn.addEventListener("click", skipLocationPrompt);

  els.cityTriggerBtn.addEventListener("click", () => {
    const isHidden = els.cityDropdown.classList.toggle("hidden");
    els.cityTriggerBtn.setAttribute("aria-expanded", String(!isHidden));
    if (!isHidden) els.citySearchInput.focus();
  });

  document.addEventListener("click", (e) => {
    if (!document.getElementById("cityPicker").contains(e.target)) {
      els.cityDropdown.classList.add("hidden");
      els.cityTriggerBtn.setAttribute("aria-expanded", "false");
    }
  });

  els.citySearchInput.addEventListener("input", (e) => handleCitySearch(e.target.value));

  els.toggleFormulaBtn.addEventListener("click", () => {
    const hidden = els.formulaDrawer.classList.toggle("hidden");
    els.toggleFormulaBtn.setAttribute("aria-expanded", String(!hidden));
    els.toggleFormulaBtn.textContent = hidden
      ? "▾ Show Automatic AQI Calculation Breakdown"
      : "▴ Hide Automatic AQI Calculation Breakdown";
  });
}

function wireProfileControls() {
  els.familyModeBtn.addEventListener("click", () => setViewMode(false));
  els.communityModeBtn.addEventListener("click", () => setViewMode(true));

  document.querySelectorAll(".toggle-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const key = chip.dataset.profile;
      state.profile[key] = !state.profile[key];
      chip.classList.toggle("active", state.profile[key]);
      chip.setAttribute("aria-pressed", String(state.profile[key]));
      runAiOptimization();
    });
  });

  [els.heatingSelect, els.cookingSelect, els.commuteSelect].forEach((sel) => {
    sel.addEventListener("change", () => {
      state.profile.heating_type = els.heatingSelect.value;
      state.profile.cooking_fuel = els.cookingSelect.value;
      state.profile.commute_mode = els.commuteSelect.value;
      runAiOptimization();
    });
  });

  els.optimizeAiBtn.addEventListener("click", runAiOptimization);
}

function wireTabsAndCalculators() {
  const tabsBar = document.querySelector(".tabs-bar");
  const tabBtns = Array.from(document.querySelectorAll(".tab-btn"));
  tabBtns.forEach((btn) => btn.addEventListener("click", () => activateTab(btn)));
  tabsBar.addEventListener("keydown", (e) => {
    const idx = tabBtns.indexOf(document.activeElement);
    if (idx === -1) return;
    const keyMap = {
      ArrowRight: (idx + 1) % tabBtns.length,
      ArrowLeft: (idx - 1 + tabBtns.length) % tabBtns.length,
      Home: 0,
      End: tabBtns.length - 1,
    };
    if (keyMap[e.key] == null) return;
    e.preventDefault();
    const nextBtn = tabBtns[keyMap[e.key]];
    activateTab(nextBtn);
    nextBtn.focus();
  });

  els.sustainableSwapsList.addEventListener("click", (e) => {
    const row = e.target.closest(".swap-row");
    if (!row) return;
    const id = row.dataset.swapId;
    const nowActive = !state.activeSwaps.has(id);
    if (nowActive) state.activeSwaps.add(id);
    else state.activeSwaps.delete(id);
    row.classList.toggle("active", nowActive);
    row.setAttribute("aria-pressed", String(nowActive));
    const pill = row.querySelector(".switch-pill");
    if (pill) pill.textContent = nowActive ? "✓ Active" : "+ Enable";
    updateImpactSimulator();
  });

  els.roomAreaSlider.addEventListener("input", updateCorsiCalculator);
  els.fanSpeedSelect.addEventListener("change", updateCorsiCalculator);
  els.communityScaleSlider.addEventListener("input", (e) => {
    state.communityHouseholds = Number(e.target.value);
    updateImpactSimulator();
  });

  els.copyBulletinBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(els.communityBulletinText.textContent);
      els.copyBulletinBtn.textContent = "✓ Copied!";
      setTimeout(() => (els.copyBulletinBtn.textContent = "📋 Copy Alert Text"), 1800);
    } catch {
      els.copyBulletinBtn.textContent = "Select & Copy Manually";
    }
  });
}

function wireModalsAndChat() {
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!els.aiSettingsModal.classList.contains("hidden")) {
      closeModal(els.aiSettingsModal);
    } else if (!els.locationModal.classList.contains("hidden")) {
      skipLocationPrompt();
    } else if (!els.cityDropdown.classList.contains("hidden")) {
      els.cityDropdown.classList.add("hidden");
      els.cityTriggerBtn.setAttribute("aria-expanded", "false");
      els.cityTriggerBtn.focus();
    }
  });

  els.openAiSettingsBtn.addEventListener("click", () => {
    els.geminiKeyInput.value = state.geminiKey;
    openModal(els.aiSettingsModal, els.geminiKeyInput);
  });
  els.closeAiModalBtn.addEventListener("click", () => closeModal(els.aiSettingsModal));
  els.aiSettingsModal.addEventListener("click", (e) => {
    if (e.target === els.aiSettingsModal) closeModal(els.aiSettingsModal);
  });
  els.saveGeminiKeyBtn.addEventListener("click", () => applyGeminiKey(els.geminiKeyInput.value));
  els.clearGeminiKeyBtn.addEventListener("click", () => applyGeminiKey(""));

  els.chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    sendChatMessage(els.chatInput.value);
  });
  document.getElementById("quickPrompts").addEventListener("click", (e) => {
    const chip = e.target.closest(".prompt-chip");
    if (chip) sendChatMessage(chip.dataset.prompt);
  });
}

function wirePwaAndExport() {
  els.printReportBtn.addEventListener("click", () => window.print());
  let deferredInstallPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    els.installPwaBtn.classList.remove("hidden");
  });
  els.installPwaBtn.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    els.installPwaBtn.classList.add("hidden");
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

function wireEvents() {
  wireLocationControls();
  wireProfileControls();
  wireTabsAndCalculators();
  wireModalsAndChat();
  wirePwaAndExport();
}

async function init() {
  updateAiBadge();
  wireEvents();
  renderSwapsList();
  updateImpactSimulator();
  updateCorsiCalculator();
  if (!els.locationModal.classList.contains("hidden")) {
    setBackgroundInert(true);
    els.grantLocationBtn.focus();
  }
  await loadCities();
}

init();

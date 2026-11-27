<p align="center">
  <img src="assets/aerohearth-logo.jpg" alt="AeroHearth Logo" width="96" />
</p>

# AeroHearth — GenAI Winter Smog & Clean-Air Companion

**AeroHearth** is a competition-ready environmental health and sustainability web application (and installable PWA) built to help families and communities navigate severe winter smog and urban air pollution.

It combines **real-time atmospheric telemetry**, a **transparent US EPA AQI calculator**, **winter thermal inversion detection**, and **GenAI-powered coaching** (Google Gemini `gemini-2.5-flash` + built-in scientific local synthesizer) to turn raw air-quality data into clear, high-impact daily decisions.

---

## Core Features

1. **Permission-First Location Access & Live Reverse Geocoding**
   - Explicitly asks for browser `Geolocation` permission with a clear privacy notice, acquires coordinates, resolves your city/neighborhood, and scans live pollutant levels automatically.
2. **All-Cities Dropdown + Global Live Search**
   - Pre-loaded with **114 curated global & winter-smog-affected cities** (`cities.js` / `cities_data.py`), plus live global city lookup via the Open-Meteo Geocoding API so any city on Earth can be selected.
3. **Automatic Real-Time US EPA AQI Calculator**
   - Fetches real-time `PM2.5`, `PM10`, `NO₂`, `SO₂`, `O₃`, `CO`, temperature, humidity, and wind speed from Open-Meteo.
   - Computes sub-indices via official EPA piecewise linear breakpoint interpolation (`aqi_engine.py` & `aqiCalculator.js`), displays the dominant pollutant and cigarette-equivalent passive load, and includes an expandable **How AQI Was Calculated** formula breakdown.
4. **Winter Thermal Inversion Trap & 24-Hour Ventilation Window**
   - Scores surface inversion severity (`Good Dispersion`, `Moderate Smog Lid`, `Severe Inversion Trap`) from wind speed, temperature, humidity, and PM2.5 accumulation, and highlights the cleanest midday airing window on a 24-hour PM2.5 curve.
5. **GenAI Low-Emission Daily Routines, IAQ Hacks & Conversational Advisor**
   - **Low-Emission Daily Routines:** Time-blocked schedule synced to your city's hourly smog peaks and cleanest airing window.
   - **Indoor Air Quality (IAQ) Hacks + DIY Corsi-Rosenthal Estimator:** Interactive Room ACH & Indoor PM2.5 calculator with custom visual guide ([corsi-rosenthal-guide.jpg](assets/corsi-rosenthal-guide.jpg)).
   - **Sustainable Swaps & Direct Impact Simulator:** Toggle household & commute swaps and scale community adoption (1–500 households) to quantify personal exposure drop (`%` and `µg/m³`), daily soot prevented (`g/day`), and monthly CO₂e saved (`kg/mo`).
   - **Community Action Bulletin & Ask AeroHearth AI:** Copyable neighborhood/school alert plus a live context-aware Q&A sidebar powered by **Gemini 2.5 Flash** (when a Gemini API key is configured) or the built-in local synthesizer.
6. **Security, Accessibility & Performance**
   - **Security:** Strict `Content-Security-Policy` and HTTP security headers (`vercel.json` & `server.py`), Gemini API key passed via `x-goog-api-key` header rather than URL query strings, validated LLM JSON responses, HTML escaping, coordinate bounds validation, and `GET`-only same-origin Service Worker caching (`sw.js`).
   - **Accessibility (WCAG 2.1 AA):** Skip-to-content link, `:focus-visible` outlines, `prefers-reduced-motion` support, modal focus management with `inert` background locking and `Escape` handling, WAI-ARIA `tablist`/`tabpanel` keyboard navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End`), `aria-live` status/chat regions, and high-contrast AQI colors.
   - **Reliability & Architecture:** Declarative table-driven US EPA AQI engines (`POLLUTANT_SPECS`), concurrent Open-Meteo telemetry & weather fetching (`ThreadPoolExecutor`), `AbortController` request-cancellation guards, fetch timeouts (`AbortSignal.timeout`), and event-delegated DOM updates.

---

## Project Structure

```text
aerohearth/
├── index.html          # Main Web App & PWA shell
├── styles.css          # Responsive dark climate-tech UI & print stylesheet
├── app.js              # Frontend state, geolocation, chart, calculators & chat
├── aqiCalculator.js    # Client-side US EPA AQI calculator & Open-Meteo fetch
├── aiClient.js         # Gemini 2.5 Flash REST + client-side GenAI synthesizer
├── cities.js           # 114 curated global cities directory (ES module)
├── manifest.json       # PWA manifest
├── sw.js               # Service worker for offline static caching
├── server.py           # Zero-dependency Python 3 HTTP server & API proxy
├── aqi_engine.py       # Python US EPA AQI & thermal inversion engine
├── genai_advisor.py    # Backend Gemini 2.5 Flash + local synthesizer
├── cities_data.py      # Python curated cities list
├── test_aerohearth.py  # Automated unit & HTTP server test suite
├── start-website.bat   # One-click Windows local web launcher
├── vercel.json         # Static deployment config for Vercel
├── netlify.toml        # Static deployment config for Netlify
└── assets/
    ├── aerohearth-logo.jpg
    └── corsi-rosenthal-guide.jpg
```

---

## Quick Start

### Option 1: Double-Click Launcher (Windows)
Run `start-website.bat` to launch the local web server and open `http://127.0.0.1:8765` in your browser.

### Option 2: Python Server
```bash
python server.py
```
Then open `http://127.0.0.1:8765`.

To enable backend Gemini Live AI, set `GEMINI_API_KEY` before starting `server.py`, or click **✦ Gemini AI Key** inside the web app UI.

### Option 3: Static Website / PWA Deployment
AeroHearth runs 100% client-side as well—deploy the repository root directly to **GitHub Pages**, **Netlify**, **Vercel**, or **Cloudflare Pages**.

---

## Running Tests

```bash
python -m unittest test_aerohearth.py -v
```

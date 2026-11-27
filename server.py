"""AeroHearth local HTTP server: serves static assets + real-time AQI & GenAI endpoints."""

from __future__ import annotations

import concurrent.futures
import json
import math
import os
import urllib.parse
import urllib.request
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from aqi_engine import assess_winter_inversion_risk, calculate_aqi_from_pollutants
from cities_data import CITIES
from genai_advisor import chat_with_ai, optimize_with_ai


ROOT_DIR = Path(__file__).resolve().parent


def _fetch_json(url: str, timeout: int = 12) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "AeroHearth/1.0 (Community Winter Smog Assistant)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_realtime_aqi(lat: float, lon: float, city_name: str = "", country: str = "") -> dict[str, Any]:
    aq_url = (
        "https://air-quality-api.open-meteo.com/v1/air-quality"
        f"?latitude={lat:.4f}&longitude={lon:.4f}"
        "&current=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,us_aqi,european_aqi"
        "&hourly=pm2_5,pm10,nitrogen_dioxide,us_aqi"
        "&forecast_days=2&timezone=auto"
    )
    wx_url = (
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat:.4f}&longitude={lon:.4f}"
        "&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code"
        "&hourly=temperature_2m,wind_speed_10m"
        "&forecast_days=2&timezone=auto"
    )

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        aq_future = pool.submit(_fetch_json, aq_url)
        wx_future = pool.submit(_fetch_json, wx_url)
        aq_raw = aq_future.result()
        wx_raw = wx_future.result()

    cur_aq = aq_raw.get("current", {})
    cur_wx = wx_raw.get("current", {})

    pollutants = {
        "pm2_5": cur_aq.get("pm2_5"),
        "pm10": cur_aq.get("pm10"),
        "no2": cur_aq.get("nitrogen_dioxide"),
        "so2": cur_aq.get("sulphur_dioxide"),
        "o3": cur_aq.get("ozone"),
        "co": cur_aq.get("carbon_monoxide"),
    }

    aqi_calc = calculate_aqi_from_pollutants(
        pm2_5_ugm3=pollutants["pm2_5"],
        pm10_ugm3=pollutants["pm10"],
        no2_ugm3=pollutants["no2"],
        so2_ugm3=pollutants["so2"],
        o3_ugm3=pollutants["o3"],
        co_ugm3=pollutants["co"],
    )

    weather = {
        "temperature_c": cur_wx.get("temperature_2m"),
        "humidity_pct": cur_wx.get("relative_humidity_2m"),
        "wind_kmh": cur_wx.get("wind_speed_10m"),
        "timezone": aq_raw.get("timezone", "UTC"),
        "observed_at": cur_aq.get("time"),
    }

    inversion = assess_winter_inversion_risk(
        temp_c=weather["temperature_c"],
        wind_kmh=weather["wind_kmh"],
        humidity_pct=weather["humidity_pct"],
        pm2_5_ugm3=pollutants["pm2_5"],
    )

    # Next 24 hours forecast + cleanest ventilation window
    hourly_aq = aq_raw.get("hourly", {})
    times = hourly_aq.get("time", [])[:24]
    pm25_series = hourly_aq.get("pm2_5", [])[:24]
    us_aqi_series = hourly_aq.get("us_aqi", [])[:24]

    forecast_24h = []
    for idx, t in enumerate(times):
        pm_val = pm25_series[idx] if idx < len(pm25_series) else None
        forecast_24h.append({
            "time": t,
            "hour": t.split("T")[1][:5] if "T" in t else t,
            "pm2_5": pm_val,
            "us_aqi": us_aqi_series[idx] if idx < len(us_aqi_series) else None,
        })

    valid_hours = [item for item in forecast_24h if item["pm2_5"] is not None]
    baseline_pm = pollutants["pm2_5"] if pollutants["pm2_5"] is not None else 0
    best_window = {"label": "13:00 – 15:00", "pm2_5": baseline_pm}
    if len(valid_hours) >= 3:
        best_slice = min(
            (valid_hours[i : i + 2] for i in range(len(valid_hours) - 1)),
            key=lambda pair: (pair[0]["pm2_5"] + pair[1]["pm2_5"]) / 2.0,
        )
        avg_pm = round((best_slice[0]["pm2_5"] + best_slice[1]["pm2_5"]) / 2.0, 1)
        best_window = {
            "label": f"{best_slice[0]['hour']} – {best_slice[1]['hour']}",
            "pm2_5": avg_pm,
        }

    return {
        "source": "open-meteo-realtime",
        "location": {
            "city": city_name or f"{lat:.2f}, {lon:.2f}",
            "country": country,
            "lat": lat,
            "lon": lon,
        },
        "pollutants": pollutants,
        "provider_reported": {
            "us_aqi": cur_aq.get("us_aqi"),
            "european_aqi": cur_aq.get("european_aqi"),
        },
        "aqi_calc": aqi_calc,
        "weather": weather,
        "inversion": inversion,
        "forecast_24h": forecast_24h,
        "best_window": best_window,
    }


class AeroHearthHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy", "geolocation=(self), camera=(), microphone=()")
        super().end_headers()

    def _send_json(self, payload: Any, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict[str, Any]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("Invalid Content-Length header") from exc
        if length <= 0:
            return {}
        if length > 1_048_576:
            raise ValueError("Request payload too large")
        raw = self.rfile.read(length)
        if len(raw) != length:
            raise ValueError("Incomplete request body")
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Expected JSON object")
        return data

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Gemini-Key")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)

        if parsed.path == "/api/health":
            self._send_json({"status": "ok", "app": "AeroHearth", "cities_count": len(CITIES)})
            return

        if parsed.path == "/api/cities":
            query = (qs.get("q", [""])[0]).strip().lower()
            if not query:
                self._send_json({"cities": CITIES})
                return
            matched = [
                c for c in CITIES
                if query in c["name"].lower() or query in c["country"].lower() or query in c["region"].lower()
            ]
            self._send_json({"cities": matched})
            return

        if parsed.path == "/api/geocode":
            query = (qs.get("q", [""])[0]).strip()[:100]
            if len(query) < 2:
                self._send_json({"results": []})
                return
            try:
                url = (
                    "https://geocoding-api.open-meteo.com/v1/search"
                    f"?name={urllib.parse.quote(query)}&count=10&language=en&format=json"
                )
                data = _fetch_json(url, timeout=8)
                results = [
                    {
                        "name": r.get("name", ""),
                        "country": r.get("country", ""),
                        "region": r.get("admin1", ""),
                        "lat": r.get("latitude"),
                        "lon": r.get("longitude"),
                    }
                    for r in (data.get("results") or [])
                ]
                self._send_json({"results": results})
            except Exception:
                self._send_json({"results": [], "error": "Geocoding service temporarily unavailable."}, status=502)
            return

        if parsed.path == "/api/aqi":
            try:
                lat = float(qs.get("lat", ["28.6139"])[0])
                lon = float(qs.get("lon", ["77.2090"])[0])
                if not (math.isfinite(lat) and math.isfinite(lon) and -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
                    self._send_json({"error": "Invalid latitude or longitude."}, status=400)
                    return
                city = qs.get("city", [""])[0][:120]
                country = qs.get("country", [""])[0][:120]
                data = fetch_realtime_aqi(lat, lon, city_name=city, country=country)
                self._send_json(data)
            except ValueError:
                self._send_json({"error": "Invalid numeric coordinates."}, status=400)
            except Exception:
                self._send_json({"error": "Unable to fetch live telemetry from upstream provider."}, status=502)
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path not in ("/api/ai/optimize", "/api/ai/chat"):
            self._send_json({"error": "Not found"}, status=404)
            return

        gemini_key = self.headers.get("X-Gemini-Key", "").strip()
        try:
            body = self._read_json_body()
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            self._send_json({"error": "Invalid JSON request body."}, status=400)
            return

        aqi_data = body.get("aqi_data") if isinstance(body.get("aqi_data"), dict) else {}
        profile = body.get("profile") if isinstance(body.get("profile"), dict) else {}

        if parsed.path == "/api/ai/optimize":
            result = optimize_with_ai(
                aqi_data=aqi_data,
                profile=profile,
                api_key=gemini_key or None,
            )
            self._send_json(result)
            return

        message = body.get("message", "")
        history = body.get("history") if isinstance(body.get("history"), list) else []
        if not isinstance(message, str):
            self._send_json({"error": "Invalid message field."}, status=400)
            return
        result = chat_with_ai(
            message=message,
            aqi_data=aqi_data,
            profile=profile,
            history=history,
            api_key=gemini_key or None,
        )
        self._send_json(result)


def run_server(host: str = "127.0.0.1", port: int = 8765) -> None:
    server = ThreadingHTTPServer((host, port), AeroHearthHandler)
    print(f"AeroHearth running at http://{host}:{port}")
    server.serve_forever()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8765"))
    run_server(port=port)

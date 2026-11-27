"""Automated verification suite for AeroHearth AQI engine, city directory, GenAI synthesizer, and HTTP server."""

import json
import math
import re
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from aqi_engine import assess_winter_inversion_risk, calculate_aqi_from_pollutants
from cities_data import CITIES
from genai_advisor import _parse_and_validate_plan, chat_with_ai, optimize_with_ai, synthesize_local_plan
from server import AeroHearthHandler


class TestAeroHearth(unittest.TestCase):
    def test_cities_valid_populated_and_synced_with_js(self):
        self.assertGreaterEqual(len(CITIES), 100)
        for city in CITIES:
            self.assertTrue(city["name"])
            self.assertTrue(-90 <= city["lat"] <= 90)
            self.assertTrue(-180 <= city["lon"] <= 180)

        js_text = (Path(__file__).resolve().parent / "cities.js").read_text(encoding="utf-8")
        js_names = re.findall(r'name:\s*"([^"]+)"', js_text)
        self.assertEqual([c["name"] for c in CITIES], js_names)

    def test_epa_aqi_all_pollutants_and_edge_cases(self):
        good = calculate_aqi_from_pollutants(pm2_5_ugm3=8.0)
        self.assertEqual(good["category"]["label"], "Good")
        self.assertLessEqual(good["aqi"], 50)

        unhealthy = calculate_aqi_from_pollutants(pm2_5_ugm3=110.0, pm10_ugm3=140.0, no2_ugm3=60.0)
        self.assertEqual(unhealthy["dominant_pollutant"], "PM2.5")
        self.assertEqual(unhealthy["category"]["label"], "Unhealthy")
        self.assertTrue(151 <= unhealthy["aqi"] <= 200)

        hazardous = calculate_aqi_from_pollutants(pm2_5_ugm3=350.0)
        self.assertGreaterEqual(hazardous["aqi"], 401)
        self.assertIn("Hazardous", hazardous["category"]["label"])

        all_six = calculate_aqi_from_pollutants(
            pm2_5_ugm3=20.0, pm10_ugm3=40.0, no2_ugm3=30.0, so2_ugm3=25.0, o3_ugm3=80.0, co_ugm3=2000.0
        )
        self.assertEqual(len(all_six["sub_indices"]), 6)

        empty = calculate_aqi_from_pollutants(pm2_5_ugm3=math.nan, pm10_ugm3=math.inf)
        self.assertEqual(empty["aqi"], 0)
        self.assertEqual(empty["dominant_label"], "N/A")
        self.assertEqual(empty["cigarette_equivalent_per_day"], 0.0)

        negative = calculate_aqi_from_pollutants(pm2_5_ugm3=-12.0)
        self.assertEqual(negative["aqi"], 0)
        self.assertEqual(negative["cigarette_equivalent_per_day"], 0.0)

    def test_winter_inversion_risk(self):
        severe = assess_winter_inversion_risk(temp_c=6.0, wind_kmh=3.0, humidity_pct=82.0, pm2_5_ugm3=120.0)
        self.assertEqual(severe["level"], "Severe Inversion Trap")
        self.assertGreaterEqual(severe["score"], 70)

        clear = assess_winter_inversion_risk(temp_c=22.0, wind_kmh=20.0, humidity_pct=40.0, pm2_5_ugm3=10.0)
        self.assertEqual(clear["level"], "Good Dispersion")

    def test_ai_optimizer_plan_validation_and_chat_fallback(self):
        sample_data = {
            "location": {"city": "New Delhi", "country": "India", "lat": 28.61, "lon": 77.21},
            "pollutants": {"pm2_5": 145.0, "pm10": 210.0, "no2": 52.0, "so2": 14.0, "o3": 38.0, "co": 1400.0},
            "aqi_calc": calculate_aqi_from_pollutants(pm2_5_ugm3=145.0, pm10_ugm3=210.0, no2_ugm3=52.0),
            "weather": {"temperature_c": 9.5, "humidity_pct": 78.0, "wind_kmh": 4.2},
            "inversion": assess_winter_inversion_risk(9.5, 4.2, 78.0, 145.0),
            "best_window": {"label": "13:00 – 15:00", "pm2_5": 98.0},
        }
        profile = {"has_children": True, "respiratory_sensitivity": True, "cooking_fuel": "gas", "commute_mode": "car"}

        plan = optimize_with_ai(sample_data, profile, api_key=None)
        self.assertEqual(len(plan["routines"]), 4)
        self.assertEqual(len(plan["iaq_hacks"]), 4)
        self.assertEqual(len(plan["alternatives"]), 4)
        self.assertIn("New Delhi", plan["community_bulletin"])

        # Fenced + partial Gemini JSON falls back cleanly for missing fields
        fallback = synthesize_local_plan(sample_data, profile)
        validated = _parse_and_validate_plan('```json\n{"headline": "Custom headline", "routines": [{"bad": 1}]}\n```', fallback)
        self.assertEqual(validated["mode"], "gemini_live")
        self.assertEqual(validated["headline"], "Custom headline")
        self.assertEqual(validated["routines"], fallback["routines"])

        chat_home = chat_with_ai("How should I seal my home tonight?", sample_data, profile, api_key=None)
        self.assertIn("Corsi-Rosenthal", chat_home["reply"])

        chat_empty = chat_with_ai("   ", sample_data, profile, history="invalid", api_key=None)
        self.assertIn("Please ask a question", chat_empty["reply"])

    def test_http_server_security_headers_and_validation(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), AeroHearthHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{port}"
        try:
            with urllib.request.urlopen(f"{base}/api/health", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                self.assertEqual(resp.headers.get("X-Content-Type-Options"), "nosniff")
                self.assertEqual(resp.headers.get("X-Frame-Options"), "DENY")
                data = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(data["status"], "ok")

            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(f"{base}/api/aqi?lat=999&lon=77", timeout=5)
            self.assertEqual(ctx.exception.code, 400)
            ctx.exception.close()

            req = urllib.request.Request(
                f"{base}/api/ai/chat",
                data=b'{"message": 123}',
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx_post:
                urllib.request.urlopen(req, timeout=5)
            self.assertEqual(ctx_post.exception.code, 400)
            ctx_post.exception.close()

            req_ok = urllib.request.Request(
                f"{base}/api/ai/optimize",
                data=json.dumps({"aqi_data": {}, "profile": {}}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req_ok, timeout=5) as resp_ok:
                self.assertEqual(resp_ok.status, 200)
                body = json.loads(resp_ok.read().decode("utf-8"))
                self.assertEqual(len(body["routines"]), 4)
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()

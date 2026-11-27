"""Automated verification suite for AeroHearth AQI engine, city directory, and GenAI synthesizer."""

import unittest
from aqi_engine import assess_winter_inversion_risk, calculate_aqi_from_pollutants
from cities_data import CITIES
from genai_advisor import chat_with_ai, optimize_with_ai


class TestAeroHearth(unittest.TestCase):
    def test_cities_valid_and_populated(self):
        self.assertGreaterEqual(len(CITIES), 100)
        for city in CITIES:
            self.assertTrue(city["name"])
            self.assertTrue(-90 <= city["lat"] <= 90)
            self.assertTrue(-180 <= city["lon"] <= 180)

    def test_epa_aqi_pm25_breakpoints(self):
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

    def test_winter_inversion_risk(self):
        severe = assess_winter_inversion_risk(temp_c=6.0, wind_kmh=3.0, humidity_pct=82.0, pm2_5_ugm3=120.0)
        self.assertEqual(severe["level"], "Severe Inversion Trap")
        self.assertGreaterEqual(severe["score"], 70)

        clear = assess_winter_inversion_risk(temp_c=22.0, wind_kmh=20.0, humidity_pct=40.0, pm2_5_ugm3=10.0)
        self.assertEqual(clear["level"], "Good Dispersion")

    def test_ai_optimizer_and_chat_fallback(self):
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

        chat = chat_with_ai("How should I seal my home tonight?", sample_data, profile, api_key=None)
        self.assertIn("Corsi-Rosenthal", chat["reply"])


if __name__ == "__main__":
    unittest.main()

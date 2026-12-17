"""Fake ESP32 for testing the dashboard. Run: python tools/simulate.py
Sends a reading every second, ramps the temperature up after ~25 s,
then sends an alert and stays in SAFE_MODE."""
import json, random, time, urllib.request

BASE = "http://localhost:8080/api"

def post(path, data):
    req = urllib.request.Request(BASE + path, json.dumps(data).encode(),
                                 {"Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=3).read()

def get(path):
    return json.loads(urllib.request.urlopen(BASE + path, timeout=3).read())

temp, dist, tick, tripped = 35.0, 20.0, 0, False
while True:
    cfg = get("/config")
    tick += 1
    if tick > 25 and not tripped:
        temp += 1.8
    else:
        temp += random.uniform(-0.3, 0.3)
    dist = max(1, dist + random.uniform(-0.8, 0.8))

    state = "SAFE_MODE" if tripped else "NORMAL"
    if not tripped and temp > cfg["tempMax"] * 0.85:
        state = "WARNING"
    if not tripped and (temp > cfg["tempMax"]):
        tripped, state = True, "SAFE_MODE"
        post("/alerts", {"reason": "Overheating", "temperature": temp,
                         "distanceCm": dist, "ts": 0})
    post("/telemetry", {"temperature": temp, "humidity": 40.0,
                        "distanceCm": dist, "state": state, "ts": 0})
    time.sleep(1)

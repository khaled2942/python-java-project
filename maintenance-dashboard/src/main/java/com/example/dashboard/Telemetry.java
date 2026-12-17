package com.example.dashboard;

/** One reading sent by the ESP32. state: NORMAL, WARNING or SAFE_MODE. */
public record Telemetry(double temperature, double humidity, double distanceCm,
                        String state, long ts) {

    /** Normalizes missing or blank states to NORMAL. */
    public Telemetry withServerTimestamp(long serverTs) {
        String normalized = (state == null || state.isBlank()) ? "NORMAL" : state.trim().toUpperCase();
        return new Telemetry(temperature, humidity, distanceCm, normalized, serverTs);
    }
}

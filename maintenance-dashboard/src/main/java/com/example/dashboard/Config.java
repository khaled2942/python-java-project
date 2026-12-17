package com.example.dashboard;

/** Alert thresholds. The ESP32 fetches these periodically. */
public record Config(double tempMax, double distanceMin, double distanceMax) {

    /** Validates threshold bounds and throws IllegalArgumentException on invalid values. */
    public void validate() {
        if (!Double.isFinite(tempMax) || !Double.isFinite(distanceMin) || !Double.isFinite(distanceMax)) {
            throw new IllegalArgumentException("All threshold values must be finite numbers.");
        }
        if (tempMax <= 0 || tempMax > 250) {
            throw new IllegalArgumentException("Max temperature must be between 0 and 250 °C.");
        }
        if (distanceMin < 0) {
            throw new IllegalArgumentException("Min distance cannot be negative.");
        }
        if (distanceMin >= distanceMax) {
            throw new IllegalArgumentException("Min distance must be smaller than max distance.");
        }
    }
}

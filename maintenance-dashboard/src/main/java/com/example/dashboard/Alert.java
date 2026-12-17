package com.example.dashboard;

/** Sent by the ESP32 AFTER it has already shut the equipment down locally. */
public record Alert(String reason, double temperature, double distanceCm, long ts) {}

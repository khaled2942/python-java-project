package com.example.dashboard;

import java.util.List;

/** Everything the browser needs on first load. */
public record DashboardState(Config config, List<Telemetry> history, List<Alert> alerts) {}

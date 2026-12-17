package com.example.dashboard;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.CopyOnWriteArrayList;

import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api")
public class ApiController {

    private static final int MAX_ITEMS = 200;

    private final Deque<Telemetry> history = new ConcurrentLinkedDeque<>();
    private final Deque<Alert> alerts = new ConcurrentLinkedDeque<>();
    private final List<SseEmitter> clients = new CopyOnWriteArrayList<>();
    private volatile Config config = new Config(60.0, 5.0, 40.0);

    // ---------- Called by the ESP32 ----------

    @PostMapping("/telemetry")
    public Map<String, String> receive(@RequestBody Telemetry t) {
        // The ESP32 may not know the real time, so the server stamps it.
        Telemetry stamped = t.withServerTimestamp(System.currentTimeMillis());
        history.addLast(stamped);
        while (history.size() > MAX_ITEMS) history.pollFirst();
        push("telemetry", stamped);
        return Map.of("ack", "ok");
    }

    @PostMapping("/alerts")
    public Map<String, String> alert(@RequestBody Alert a) {
        String reason = (a.reason() == null || a.reason().isBlank()) ? "Safety shutdown" : a.reason().trim();
        Alert stamped = new Alert(reason, a.temperature(), a.distanceCm(), System.currentTimeMillis());
        alerts.addLast(stamped);
        while (alerts.size() > MAX_ITEMS) alerts.pollFirst();
        push("alert", stamped);
        return Map.of("ack", "received"); // confirmation comes after the local shutdown
    }

    @GetMapping("/config")
    public Config getConfig() {
        return config;
    }

    // ---------- Called by the dashboard ----------

    @PutMapping("/config")
    public Config setConfig(@RequestBody Config c) {
        c.validate();
        this.config = c;
        push("config", c);
        return c;
    }

    @GetMapping("/state")
    public DashboardState state() {
        return new DashboardState(config, new ArrayList<>(history), new ArrayList<>(alerts));
    }

    @GetMapping("/stream")
    public SseEmitter stream() {
        SseEmitter emitter = new SseEmitter(0L); // no timeout
        clients.add(emitter);
        emitter.onCompletion(() -> clients.remove(emitter));
        emitter.onTimeout(() -> clients.remove(emitter));
        emitter.onError(e -> clients.remove(emitter));
        try {
            // Flush headers and an initial event immediately so EventSource.onopen fires right away.
            emitter.send(SseEmitter.event().name("connected").data("ok"));
        } catch (IOException | IllegalStateException ex) {
            clients.remove(emitter);
        }
        return emitter;
    }

    // Keeps idle connections open through proxies and browsers.
    @Scheduled(fixedRate = 15000)
    public void heartbeat() {
        push("ping", "ok");
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleValidation(IllegalArgumentException ex) {
        return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
    }

    private void push(String name, Object data) {
        for (SseEmitter c : clients) {
            try {
                c.send(SseEmitter.event().name(name).data(data));
            } catch (IOException | IllegalStateException ex) {
                clients.remove(c);
            }
        }
    }
}

# Equipment monitor dashboard (Spring Boot)

## Run in VS Code
1. Install JDK 17+ and Maven (check with `java -version` and `mvn -v`).
2. In VS Code install the "Extension Pack for Java" and "Spring Boot Extension Pack".
3. File > Open Folder > this folder.
4. Open `DashboardApplication.java` and click Run above `main`
   (or in a terminal: `mvn spring-boot:run`).
5. Open http://localhost:8080

## Test without the ESP32
In a second terminal: `python tools/simulate.py`
The page goes live, warns, then enters safe mode and logs an alert.

## API for the ESP32 (MicroPython)
| Method | Path             | Purpose                          |
|--------|------------------|----------------------------------|
| POST   | /api/telemetry   | send a reading                   |
| POST   | /api/alerts      | report a safety shutdown         |
| GET    | /api/config      | fetch thresholds                 |

Telemetry body: {"temperature":41.2,"humidity":38,"distanceCm":12.5,"state":"NORMAL","ts":0}
Alert body:     {"reason":"Overheating","temperature":71.3,"distanceCm":12.5,"ts":0}
state is NORMAL, WARNING or SAFE_MODE. Use the PC's LAN IP (not localhost) in the ESP32 code.

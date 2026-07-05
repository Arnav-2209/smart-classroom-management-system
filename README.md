# Smart Classroom Command Center

A full-stack IoT command center for classroom monitoring, automation, doubt management, and exam-mode wireless device detection — built on an ESP32-S3 firmware stack, a TypeScript-backed web dashboard, Firebase Realtime Database for live control state, and ThingSpeak for sensor telemetry.

<!-- Badges: update the repo URL once this is pushed -->
![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178C6?logo=typescript&logoColor=white)
![ESP32](https://img.shields.io/badge/ESP32--S3-Arduino-00979D?logo=arduino&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Realtime%20DB-FFCA28?logo=firebase&logoColor=black)
![ThingSpeak](https://img.shields.io/badge/ThingSpeak-Telemetry-1D3557)
![License](https://img.shields.io/badge/license-MIT-green)

![Dashboard preview](docs/dashboard-original.png)

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Data Flow](#data-flow)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Firmware Setup](#firmware-setup)
- [Hardware Prototype](#hardware-prototype)
- [Live Telemetry (ThingSpeak)](#live-telemetry-thingspeak)
- [Firebase Realtime Database Schema](#firebase-realtime-database-schema)
- [TypeScript Analytics Layer](#typescript-analytics-layer)
- [Security Notes](#security-notes)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Overview

The system pairs cheap, off-the-shelf sensors on an ESP32-S3 with two cloud services that each do one job well: **ThingSpeak** streams read-only sensor telemetry, and **Firebase Realtime Database** carries the two-way control state (manual overrides, exam mode, doubt queue, alerts). A static web dashboard polls/subscribes to both and gives a teacher or admin a single pane of glass for the room.

Derived analytics (comfort score, room readiness, utilization band, energy estimate, wireless-device risk level) are computed from raw sensor values using pure, typed functions in [`src/app.ts`](src/app.ts), so the scoring logic is unit-testable independent of the DOM or any cloud SDK.

## Architecture

```mermaid
flowchart LR
    subgraph Hardware["Classroom Hardware (ESP32-S3)"]
        DHT[DHT22 - Temp / Humidity]
        PIR[PIR Motion Sensor]
        US1[Ultrasonic - Entry]
        US2[Ultrasonic - Exit]
        LDR[LDR - Ambient Light]
        BLE[BLE/WiFi Scanner - Exam Mode]
        REL[Relay - Fan]
        LED[LED - Light]
        BUZ[Buzzer]
        MCU((ESP32-S3))
        DHT --> MCU
        PIR --> MCU
        US1 --> MCU
        US2 --> MCU
        LDR --> MCU
        BLE --> MCU
        MCU --> REL
        MCU --> LED
        MCU --> BUZ
    end

    subgraph Cloud["Cloud Services"]
        TS[(ThingSpeak Channel<br/>sensor telemetry)]
        FB[(Firebase Realtime DB<br/>controls, doubts, alerts, exam mode)]
    end

    subgraph Client["Web Dashboard"]
        DASH[Dashboard - HTML/CSS/JS]
        ANALYTICS[Analytics Layer - TypeScript]
        DASH --- ANALYTICS
    end

    MCU -- "HTTP POST sensor fields" --> TS
    MCU <-- "read/write control state" --> FB
    TS -- "poll every ~16s" --> DASH
    FB <-- "onValue / set / update" --> DASH
    DASH --> Teacher([Teacher / Admin])
```

## Data Flow

```mermaid
sequenceDiagram
    participant ESP32
    participant ThingSpeak
    participant Firebase
    participant Dashboard
    participant Teacher

    ESP32->>ThingSpeak: POST temp, humidity, occupancy, light, fan, LDR, wifi/BT counts
    ESP32->>Firebase: Sync current relay/LED/exam-mode state
    Dashboard->>ThingSpeak: GET latest channel feed (poll)
    Dashboard->>Firebase: Subscribe via onValue (doubts, alerts, controls)
    Teacher->>Dashboard: Toggle exam mode / resolve a doubt / adjust fan threshold
    Dashboard->>Firebase: update() / set()
    Firebase-->>ESP32: Push updated control state
    ESP32-->>ESP32: Apply relay/LED/buzzer state locally
```

## Features

- Live classroom metrics: temperature, humidity, occupancy, and a derived comfort score
- Smart automation panel for light, fan, buzzer, and configurable fan threshold
- Occupancy map showing occupied vs. available classroom zones
- Doubt queue for teacher-assistance workflows, backed by Firebase
- Exam mode panel tracking WiFi/Bluetooth device counts and flagging security risk
- Activity timeline and alert log for auditability
- CSV export for reports
- Demo mode that runs fully client-side with no cloud credentials required

![Automation, doubt queue, alerts, and activity timeline](docs/dashboard-automation.png)

## Tech Stack

| Layer | Technology |
|---|---|
| Firmware | Arduino C++ on ESP32-S3, `Firebase_ESP_Client`, `DHT`, `BLEDevice` |
| Sensors/Actuators | DHT22, PIR, LDR, dual ultrasonic (entry/exit), relay, buzzer, push buttons |
| Telemetry | ThingSpeak (8-field channel, HTTP polling) |
| Control plane | Firebase Realtime Database |
| Web dashboard | HTML, CSS, vanilla JS (`web/app.js`) |
| Analytics/types | TypeScript (`src/app.ts`), typechecked separately from the deployed JS |

## Project Structure

```text
.
├── web/                        # Deployable static dashboard
│   ├── index.html
│   ├── app.js                  # Dashboard logic (mirrors src/app.ts analytics)
│   ├── style.css
│   ├── firebase-config.js      # Local only — gitignored
│   └── firebase-config.example.js
├── src/
│   └── app.ts                  # Typed telemetry models + analytics functions (unit-testable)
├── firmware/
│   ├── SmartClassroom.ino      # ESP32-S3 firmware
│   ├── secrets.h               # Local only — gitignored
│   └── secrets.example.h
├── docs/                       # Screenshots, diagrams, report assets
├── package.json
└── tsconfig.json
```

## Getting Started

```bash
git clone https://github.com/<your-username>/smart-classroom-management-system.git
cd smart-classroom-management-system
python3 -m http.server 8000 --directory web
```

Open `http://localhost:8000`. The dashboard boots in **demo mode** with no configuration.

To connect live services:

1. Copy `web/firebase-config.example.js` → `web/firebase-config.js` and fill in your Firebase project values.
2. Add your ThingSpeak channel ID and read API key to the same file.
3. Refresh the page — the connection status chip will switch from `demo` to `live`.

## Firmware Setup

1. Open `firmware/SmartClassroom.ino` in the Arduino IDE (or PlatformIO).
2. Copy `firmware/secrets.example.h` → `firmware/secrets.h` and fill in WiFi, ThingSpeak, and Firebase credentials. This file is gitignored — never commit it.
3. Install board support for ESP32 and the libraries: `Firebase ESP Client`, `DHT sensor library`, `BLEDevice` (bundled with the ESP32 core).
4. Select your ESP32-S3 board and upload.

## Hardware Prototype

![Breadboard prototype: ESP32-S3 with DHT22, PIR, dual ultrasonic sensors, and relay module](docs/hardware-prototype.jpeg)

Breadboard build used during development — ESP32-S3 wired to the DHT22 (temperature/humidity), PIR motion sensor, dual HC-SR04 ultrasonic sensors (entry/exit occupancy counting), and a relay module driving the fan.

## Live Telemetry (ThingSpeak)

Sensor data streamed from the firmware to the ThingSpeak channel during a live test run:

| Temperature (Field 1) | Humidity (Field 2) |
|---|---|
| ![Temperature over time](docs/thingspeak-temperature.png) | ![Humidity over time](docs/thingspeak-humidity.png) |

| Occupancy (Field 3) | LDR / Ambient Light (Field 6) |
|---|---|
| ![Occupancy over time](docs/thingspeak-occupancy.jpeg) | ![LDR readings over time](docs/thingspeak-ldr.jpeg) |

The dip and recovery in the occupancy chart corresponds to a class ending and the next one beginning — captured by the dual ultrasonic entry/exit counters on the firmware side.

## Firebase Realtime Database Schema

```text
classroom/
└── lt04/
    ├── doubts/          # { desk, text, time, status }
    ├── alerts/          # { time, message, type }
    ├── examMode/        # { enabled, wifiDevices, btDevices }
    ├── fanThreshold      # number (°C)
    └── controls/         # { light, fan, buzzer, manualOverride }
```

## TypeScript Analytics Layer

The deployed dashboard runs from `web/app.js`. The typed model and pure analytics functions (`parseFeed`, `calculateInsights`) live in `src/app.ts` and are the reference implementation — `web/app.js` mirrors this logic for the browser.

```bash
npm install
npm run typecheck
```

Because `calculateInsights` and `parseFeed` are pure functions with no DOM or SDK dependency, they're straightforward to cover with unit tests (see [Roadmap](#roadmap)).

## Security Notes

- `web/firebase-config.js` and `firmware/secrets.h` are gitignored — only the `.example.js` / `.example.h` templates are committed.
- Lock down Firebase Realtime Database rules before deploying with live credentials; the config here does not include RTDB security rules, so anonymous read/write should not be left open on a public database.
- The ThingSpeak read API key exposed to the browser is read-only; do not reuse a write key on the client.

## Roadmap

- [ ] Add unit tests (Vitest/Jest) for `parseFeed` and `calculateInsights`
- [ ] Add GitHub Actions CI to run `npm run typecheck` (and tests) on every PR
- [ ] Add ESLint + Prettier for consistent formatting across `web/` and `src/`
- [ ] Publish the dashboard via GitHub Pages for a live, no-setup demo
- [ ] Replace fixed polling interval with exponential backoff on ThingSpeak failures
- [ ] Add real Firebase RTDB security rules to the repo for reference

## Contributing

Contributions, issues, and suggestions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Contributors

- [Arnav](https://github.com/Arnav-2209)
- [Kinjal](https://github.com/Kinjal2207)

## License

Released under the [MIT License](LICENSE).

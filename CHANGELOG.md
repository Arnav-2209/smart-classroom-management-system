# Changelog

All notable changes to this project are documented here.
This format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Architecture and data-flow diagrams to the README
- MIT License, CONTRIBUTING guide, and this changelog
- GitHub Actions CI workflow for TypeScript typechecking

### Changed
- Removed course/lab-specific framing from firmware header comments

## [1.0.0] - 2026-07-05

### Added
- ESP32-S3 firmware for temperature/humidity, occupancy, ambient light, and exam-mode wireless device detection
- ThingSpeak telemetry integration and Firebase Realtime Database control plane
- Web dashboard with metric cards, occupancy map, automation controls, doubt queue, alert log, and activity timeline
- TypeScript analytics layer (`src/app.ts`) for comfort score, utilization, readiness, and risk level
- Demo mode requiring no cloud credentials

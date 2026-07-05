// ============================================================
//   Smart Classroom Management System
//   ESP32-S3 | ThingSpeak (sensors) + Firebase (controls)
//
//   ThingSpeak Channel Fields:
//     Field 1 → Temperature (°C)
//     Field 2 → Humidity (%)
//     Field 3 → Occupancy (count)
//     Field 4 → Light state (0/1)
//     Field 5 → Fan state (0/1)
//     Field 6 → LDR value (raw ADC)
//     Field 7 → WiFi devices (exam mode)
//     Field 8 → BT devices (exam mode)
//
//   Firebase paths (interactive controls only):
//     /classroom/lt04/doubts/        → doubt queue
//     /classroom/lt04/alerts/        → alerts log
//     /classroom/lt04/examMode/      → exam mode toggle + device counts
//     /classroom/lt04/fanThreshold   → fan temp threshold
//     /classroom/lt04/controls/      → buzzer, manual overrides
//
//   Hardware:
//     Relay (single) → Fan → GPIO 17
//     LED (Red)      → Light → GPIO 16
//     LED (Green)    → Status → GPIO 2
// ============================================================

// ── LIBRARIES ──────────────────────────────────────────────
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <HTTPClient.h>
#include <Firebase_ESP_Client.h>
#include <addons/TokenHelper.h>
#include <addons/RTDBHelper.h>
#include <DHT.h>
#include <time.h>
#include <esp_wifi.h>
#include <BLEDevice.h>
#include <BLEScan.h>
#include <BLEAdvertisedDevice.h>
#include "secrets.h"

// ── CLOUD CONFIG ───────────────────────────────────────────
// Copy secrets.example.h to secrets.h and fill in your local credentials.
#define TS_HOST "api.thingspeak.com"

// ── PIN DEFINITIONS ────────────────────────────────────────
#define DHTPIN          4
#define DHTTYPE         DHT22
#define PIR_PIN         13
#define LDR_PIN         2
#define TRIG1           5      // Ultrasonic 1 — Entry
#define ECHO1           18
#define TRIG2           6      // Ultrasonic 2 — Exit
#define ECHO2           19
#define LED_LIGHT       16     // Red LED — represents light
#define RELAY_FAN       17     // Relay — controls fan
#define BUZZER_PIN      20
#define STATUS_LED      2      // Green LED — system status
#define BTN1_PIN        21     // Desk 1
#define BTN2_PIN        12     // Desk 2
#define BTN3_PIN        1      // Desk 3
#define BTN4_PIN        10     // Desk 4

// ── THRESHOLDS ─────────────────────────────────────────────
#define TEMP_THRESHOLD      30.0
#define LDR_THRESHOLD       2000
#define DISTANCE_THRESHOLD  50     // cm
#define SESSION_START_HOUR  8
#define SESSION_END_HOUR    22

// ── THINGSPEAK INTERVAL ────────────────────────────────────
// Free tier minimum = 15 seconds between updates
#define TS_INTERVAL_MS      15000

// ── FIREBASE INTERVAL (for reading controls) ───────────────
#define FIREBASE_READ_MS    5000

// ── OBJECTS ────────────────────────────────────────────────
DHT dht(DHTPIN, DHTTYPE);
FirebaseData fbdo;
FirebaseAuth auth;
FirebaseConfig fbConfig;
BLEScan* pBLEScan;
WiFiClient wifiClient;

// ── STATE VARIABLES ────────────────────────────────────────
int   occupancy       = 0;
bool  examMode        = false;
bool  lightState      = false;
bool  fanState        = false;
int   doubtCount      = 0;
int   wifiDeviceCount = 0;
int   btDeviceCount   = 0;
float fanThreshold    = TEMP_THRESHOLD;

// Debounce
unsigned long lastBtn1 = 0, lastBtn2 = 0, lastBtn3 = 0, lastBtn4 = 0;
#define DEBOUNCE_MS 300

// Timing
unsigned long lastTSSend       = 0;
unsigned long lastFirebaseRead = 0;

// Ultrasonic
bool sensor1Triggered = false;
bool sensor2Triggered = false;
unsigned long sensor1Time = 0;
unsigned long sensor2Time = 0;
#define SENSOR_TIMEOUT 500

// BLE scan
#define BLE_SCAN_TIME 3

// Promiscuous WiFi scan
int promiscuousCount = 0;

// ── PROMISCUOUS CALLBACK ───────────────────────────────────
void IRAM_ATTR promiscuousCallback(void* buf, wifi_promiscuous_pkt_type_t type) {
  if (type == WIFI_PKT_MGMT) {
    wifi_promiscuous_pkt_t* pkt = (wifi_promiscuous_pkt_t*)buf;
    uint8_t* payload = pkt->payload;
    if ((payload[0] & 0xFC) == 0x40) {
      promiscuousCount++;
    }
  }
}

// ── HELPERS ────────────────────────────────────────────────

bool isWithinSessionHours() {
  struct tm timeinfo;
  if (!getLocalTime(&timeinfo)) return true;
  int hour = timeinfo.tm_hour;
  return (hour >= SESSION_START_HOUR && hour < SESSION_END_HOUR);
}

long getDistance(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 30000);
  return duration * 0.034 / 2;
}

void beep(int times, int durationMs) {
  for (int i = 0; i < times; i++) {
    digitalWrite(BUZZER_PIN, HIGH);
    delay(durationMs);
    digitalWrite(BUZZER_PIN, LOW);
    if (i < times - 1) delay(150);
  }
}

void setLight(bool state) {
  lightState = state;
  digitalWrite(LED_LIGHT, state ? HIGH : LOW);
  Serial.println("Light: " + String(state ? "ON" : "OFF"));
}

void setFan(bool state) {
  fanState = state;
  digitalWrite(RELAY_FAN, state ? HIGH : LOW);
  Serial.println("Fan: " + String(state ? "ON" : "OFF"));
}

// ── SEND ALERT TO FIREBASE ─────────────────────────────────
void sendAlert(String message) {
  if (!Firebase.ready()) return;
  String path = "/classroom/lt04/alerts/alert_" + String(millis());
  FirebaseJson alertJson;
  alertJson.set("message", message);
  alertJson.set("time", String(millis()));
  Firebase.RTDB.setJSON(&fbdo, path.c_str(), &alertJson);
  Serial.println("ALERT → Firebase: " + message);
}

// ── RAISE DOUBT → FIREBASE ─────────────────────────────────
void raiseDoubt(int deskNumber) {
  doubtCount++;
  if (Firebase.ready()) {
    String path = "/classroom/lt04/doubts/doubt_" + String(millis());
    FirebaseJson doubtJson;
    doubtJson.set("desk", deskNumber);
    doubtJson.set("status", "pending");
    doubtJson.set("text", "");
    doubtJson.set("time", String(millis()));
    Firebase.RTDB.setJSON(&fbdo, path.c_str(), &doubtJson);
    Firebase.RTDB.setInt(&fbdo, "/classroom/lt04/sensors/doubtCount", doubtCount);
  }
  Serial.println("Doubt raised — Desk " + String(deskNumber));
  beep(1, 100);
}

// ── READ EXAM MODE FROM FIREBASE ───────────────────────────
void checkExamMode() {
  if (!Firebase.ready()) return;
  if (Firebase.RTDB.getBool(&fbdo, "/classroom/lt04/examMode/active")) {
    bool newMode = fbdo.boolData();
    if (newMode != examMode) {
      examMode = newMode;
      Serial.println("Exam Mode: " + String(examMode ? "ON" : "OFF"));
      beep(examMode ? 3 : 1, 150);
    }
  }
}

// ── READ FAN THRESHOLD FROM FIREBASE ──────────────────────
void checkFanThreshold() {
  if (!Firebase.ready()) return;
  if (Firebase.RTDB.getFloat(&fbdo, "/classroom/lt04/fanThreshold")) {
    fanThreshold = fbdo.floatData();
    Serial.println("Fan threshold updated: " + String(fanThreshold));
  }
}

// ── SEND SENSOR DATA TO THINGSPEAK ────────────────────────
bool sendToThingSpeak(float temp, float hum, int occ, int ldr,
                       int wifiDev, int btDev) {
  if (WiFi.status() != WL_CONNECTED) return false;

  HTTPClient http;
  String url = "http://api.thingspeak.com/update";

  String payload = "api_key=" + String(TS_WRITE_API_KEY)
    + "&field1=" + String(temp, 1)
    + "&field2=" + String(hum, 1)
    + "&field3=" + String(occ)
    + "&field4=" + String(lightState ? 1 : 0)
    + "&field5=" + String(fanState  ? 1 : 0)
    + "&field6=" + String(ldr)
    + "&field7=" + String(wifiDev)
    + "&field8=" + String(btDev);

  http.begin(url);
  http.addHeader("Content-Type", "application/x-www-form-urlencoded");
  int httpCode = http.POST(payload);
  http.end();

  if (httpCode == 200) {
    Serial.println("[ThingSpeak] Data sent OK");
    return true;
  } else {
    Serial.println("[ThingSpeak] Error: " + String(httpCode));
    return false;
  }
}

// ── EXAM MODE — WIFI SCAN ──────────────────────────────────
void runWifiScan() {
  promiscuousCount = 0;
  wifi_promiscuous_filter_t filter = {.filter_mask = WIFI_PROMIS_FILTER_MASK_MGMT};
  esp_wifi_set_promiscuous_filter(&filter);
  esp_wifi_set_promiscuous_rx_cb(&promiscuousCallback);
  esp_wifi_set_promiscuous(true);
  delay(3000);
  esp_wifi_set_promiscuous(false);
  wifiDeviceCount = promiscuousCount;
  Serial.println("WiFi devices detected: " + String(wifiDeviceCount));
}

// ── EXAM MODE — BLE SCAN ───────────────────────────────────
void runBLEScan() {
  BLEScanResults* results = pBLEScan->start(BLE_SCAN_TIME, false);
  if (results != nullptr) {
    btDeviceCount = results->getCount();
  } else {
    btDeviceCount = 0;
  }
  pBLEScan->clearResults();
  Serial.println("BT devices detected: " + String(btDeviceCount));
}

// ── SETUP ──────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  delay(500);

  // Pin modes
  pinMode(PIR_PIN,    INPUT);
  pinMode(LDR_PIN,    INPUT);
  pinMode(TRIG1,      OUTPUT);
  pinMode(ECHO1,      INPUT);
  pinMode(TRIG2,      OUTPUT);
  pinMode(ECHO2,      INPUT);
  pinMode(LED_LIGHT,  OUTPUT);
  pinMode(RELAY_FAN,  OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(STATUS_LED, OUTPUT);
  pinMode(BTN1_PIN,   INPUT_PULLUP);
  pinMode(BTN2_PIN,   INPUT_PULLUP);
  pinMode(BTN3_PIN,   INPUT_PULLUP);
  pinMode(BTN4_PIN,   INPUT_PULLUP);

  digitalWrite(LED_LIGHT,  LOW);
  digitalWrite(RELAY_FAN,  LOW);
  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(STATUS_LED, LOW);

  dht.begin();
  Serial.println("DHT22 initialized");

  // WiFi
  Serial.print("Connecting to WiFi");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  int wifiRetry = 0;
  while (WiFi.status() != WL_CONNECTED && wifiRetry < 30) {
    delay(500);
    Serial.print(".");
    wifiRetry++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connected: " + WiFi.localIP().toString());
    digitalWrite(STATUS_LED, HIGH);
  } else {
    Serial.println("\nWiFi failed — running in offline mode");
  }

  // NTP (IST = UTC+5:30)
  configTime(19800, 0, "pool.ntp.org", "time.nist.gov");
  Serial.println("NTP synced");

  // Firebase (for interactive controls only)
  fbConfig.api_key      = FIREBASE_API_KEY;
  fbConfig.database_url = FIREBASE_DB_URL;
  fbConfig.token_status_callback = tokenStatusCallback;
  Firebase.begin(&fbConfig, &auth);
  Firebase.reconnectWiFi(true);
  fbdo.setResponseSize(4096);
  Serial.println("Firebase initialized (controls only)");

  // BLE
  BLEDevice::init("SmartClassroom_ESP32");
  pBLEScan = BLEDevice::getScan();
  pBLEScan->setActiveScan(true);
  pBLEScan->setInterval(100);
  pBLEScan->setWindow(99);
  Serial.println("BLE initialized");

  // Firebase defaults (controls/interactive only)
  Firebase.RTDB.setInt(&fbdo,   "/classroom/lt04/sensors/doubtCount", 0);
  Firebase.RTDB.setBool(&fbdo,  "/classroom/lt04/examMode/active",    false);
  Firebase.RTDB.setFloat(&fbdo, "/classroom/lt04/fanThreshold",       TEMP_THRESHOLD);

  //beep(2, 200);
  Serial.println("\n=== System Ready ===");
  Serial.println("ThingSpeak → sensor data (every 15s)");
  Serial.println("Firebase   → doubts, alerts, exam mode, threshold");
}

// ── MAIN LOOP ──────────────────────────────────────────────
void loop() {

  // ── 1. READ DHT22 ──────────────────────────────────────
  float temperature = dht.readTemperature();
  float humidity    = dht.readHumidity();

  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("DHT22 read failed — skipping loop");
    delay(1000);
    return;
  }

  // ── 2. READ PIR + LDR ──────────────────────────────────
  bool pirState = digitalRead(PIR_PIN);
  int  ldrValue = analogRead(LDR_PIN);

  Serial.printf("[Sensors] Temp: %.1f°C | Hum: %.1f%% | PIR: %d | LDR: %d | Occ: %d\n",
                temperature, humidity, pirState, ldrValue, occupancy);

  // ── 3. OCCUPANCY COUNTING ──────────────────────────────
  long dist1 = getDistance(TRIG1, ECHO1);
  long dist2 = getDistance(TRIG2, ECHO2);

  if (dist1 < DISTANCE_THRESHOLD && !sensor1Triggered) {
    sensor1Triggered = true;
    sensor1Time = millis();
  }
  if (dist2 < DISTANCE_THRESHOLD && !sensor2Triggered) {
    sensor2Triggered = true;
    sensor2Time = millis();
  }

  if (sensor1Triggered && sensor2Triggered) {
    if (sensor1Time <= sensor2Time) {
      occupancy++;
      Serial.println(">>> ENTRY detected. Occupancy: " + String(occupancy));
    } else {
      occupancy = max(0, occupancy - 1);
      Serial.println("<<< EXIT detected. Occupancy: " + String(occupancy));
    }
    sensor1Triggered = false;
    sensor2Triggered = false;
  }

  if (sensor1Triggered && (millis() - sensor1Time > SENSOR_TIMEOUT)) sensor1Triggered = false;
  if (sensor2Triggered && (millis() - sensor2Time > SENSOR_TIMEOUT)) sensor2Triggered = false;

  // ── 4. AUTOMATION LOGIC ────────────────────────────────
  if (!examMode) {
    bool shouldLightOn = (pirState == HIGH) && (ldrValue < LDR_THRESHOLD);
    if (shouldLightOn != lightState) setLight(shouldLightOn);

    bool shouldFanOn = (temperature > fanThreshold);
    if (shouldFanOn != fanState) setFan(shouldFanOn);

    if (pirState == HIGH && !isWithinSessionHours()) {
      Serial.println("!!! INTRUSION ALERT !!!");
      beep(3, 300);
      sendAlert("Unauthorized motion detected outside session hours");
    }
  }

  // ── 5. PUSH BUTTONS (doubt → Firebase) ────────────────
  if (digitalRead(BTN1_PIN) == LOW && millis() - lastBtn1 > DEBOUNCE_MS) {
    lastBtn1 = millis(); raiseDoubt(1);
  }
  if (digitalRead(BTN2_PIN) == LOW && millis() - lastBtn2 > DEBOUNCE_MS) {
    lastBtn2 = millis(); raiseDoubt(2);
  }
  if (digitalRead(BTN3_PIN) == LOW && millis() - lastBtn3 > DEBOUNCE_MS) {
    lastBtn3 = millis(); raiseDoubt(3);
  }
  if (digitalRead(BTN4_PIN) == LOW && millis() - lastBtn4 > DEBOUNCE_MS) {
    lastBtn4 = millis(); raiseDoubt(4);
  }

  // ── 6. EXAM MODE SCANNING ──────────────────────────────
  if (examMode) {
    Serial.println("--- Exam Mode Scan ---");
    runWifiScan();
    runBLEScan();

    int total = wifiDeviceCount + btDeviceCount;
    Serial.println("Total devices: " + String(total));

    // Push exam device counts to Firebase (interactive)
    if (Firebase.ready()) {
      Firebase.RTDB.setInt(&fbdo, "/classroom/lt04/examMode/wifiDevices", wifiDeviceCount);
      Firebase.RTDB.setInt(&fbdo, "/classroom/lt04/examMode/btDevices",   btDeviceCount);
      Firebase.RTDB.setInt(&fbdo, "/classroom/lt04/examMode/total",       total);
    }

    if (total > 0) {
      beep(2, 400);
      sendAlert("Devices detected — WiFi: " + String(wifiDeviceCount) + " | BT: " + String(btDeviceCount));
    }
  }

  // ── 7. SEND SENSOR DATA TO THINGSPEAK (every 15s) ─────
  if (millis() - lastTSSend > TS_INTERVAL_MS) {
    lastTSSend = millis();
    sendToThingSpeak(temperature, humidity, occupancy, ldrValue,
                     wifiDeviceCount, btDeviceCount);
  }

  // ── 8. READ CONTROLS FROM FIREBASE (every 5s) ─────────
  if (millis() - lastFirebaseRead > FIREBASE_READ_MS) {
    lastFirebaseRead = millis();
    checkExamMode();
    checkFanThreshold();
  }

  delay(200);
}

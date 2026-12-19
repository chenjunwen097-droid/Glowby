#pragma once

// Copy this file to firmware/include/config.h (gitignored) and fill in real
// values. Never commit real credentials. If config.h is absent the firmware
// builds in serial self-test / detection-only mode with MQTT disabled.
//
// 2.4 GHz WiFi only (ESP32-S3 STA). Slot must be "A" or "B"; pair/device ids
// use [A-Za-z0-9_-].

#define CONFLICT_WIFI_SSID "your-2.4ghz-ssid"
#define CONFLICT_WIFI_PASS "your-wifi-password"

#define CONFLICT_MQTT_HOST "192.168.1.10"
#define CONFLICT_MQTT_PORT 1883

#define CONFLICT_PAIR_ID "pair1"
#define CONFLICT_SLOT "A"
#define CONFLICT_DEVICE_ID "conflict-node-a"

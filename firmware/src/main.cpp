#ifdef ARDUINO

#include <Arduino.h>
#include <stdio.h>
#include <string.h>

#include "core/pins.h"
#include "features/conflict_monitor/pcm_features.h"
#include "features/conflict_monitor/conflict_detector.h"
#include "features/conflict_monitor/feature_frontend.h"
#include "features/conflict_monitor/feature_window.h"
#include "drivers/i2s_capture.h"
#include "features/status_led/status_led.h"
#include "drivers/ws2812_panel.h"
#include "features/breathing_guidance/config.h"
#include "features/breathing_guidance/policy.h"
#include "features/breathing_guidance/render.h"
#include "features/breathing_guidance/session.h"

// Local secrets live in firmware/include/config.h (gitignored). When absent
// the firmware runs in serial self-test / detection-only mode (MQTT off).
#if defined(__has_include)
#if __has_include("config.h")
#include "config.h"
#define CONFLICT_HAS_CONFIG 1
#endif
#endif

#if defined(CONFLICT_HAS_CONFIG) && defined(CONFLICT_WIFI_SSID) &&     \
    defined(CONFLICT_WIFI_PASS) && defined(CONFLICT_MQTT_HOST) &&      \
    defined(CONFLICT_PAIR_ID) && defined(CONFLICT_SLOT) &&             \
    defined(CONFLICT_DEVICE_ID)
#include "features/node_link/contract.h"
#include "features/node_link/mqtt_node.h"
#define CONFLICT_MQTT_ENABLED 1
#endif

#ifndef CONFLICT_MQTT_PORT
#define CONFLICT_MQTT_PORT 1883
#endif

using conflict_voice::Rgb;

namespace {

// Baseline-to-be-calibrated capture settings.
constexpr size_t kCaptureWords = 512;   // 16 ms stereo @ 16 kHz
constexpr uint32_t kSelfTestStepMs = 400;
constexpr uint32_t kLoopDelayMs = 2;
constexpr uint32_t kLedTickMs = 80;
constexpr uint32_t kEventLedHoldMs = 2000;
constexpr uint32_t kMicPrintMs = 500;
constexpr uint32_t kDetPrintMs = 1000;
constexpr size_t kMaxWindowsPerFeed = 8;

// All large objects are file-scope statics (BSS), never stack locals:
// ConflictDetector's rings are tens of KB, far beyond the 8 KB loopTask stack.
int16_t g_mono[kCaptureWords / 2];
int32_t g_raw[kCaptureWords];
Rgb g_colors[conflict_voice::kPixelCount];

conflict_voice::EspI2sFrameSource g_source;
conflict_voice::Ws2812Panel g_panel(conflict_voice::pins::kLedData);
conflict_voice::AcousticFrontend g_frontend;
conflict_voice::ConflictDetector g_detector;

// Breathing guidance: parameter table, pure session and pure selector.
// capMs defaults to the 60 s short-test value in config.h; the product target
// is 180 s and is changed in one place (features/breathing_guidance/config.h).
conflict_voice::breathing::BreathingConfig g_breathConfig;
conflict_voice::breathing::Session g_breath(g_breathConfig);

bool g_i2sReady = false;
uint32_t g_lastEventMs = 0;
bool g_hasEvent = false;
conflict_voice::breathing::Visual g_lastVisual =
    conflict_voice::breathing::Visual::Error;
bool g_hasVisual = false;
bool g_muted = false;

bool isMuted() {
    return digitalRead(conflict_voice::pins::kMute) == LOW;
}

// Logs a breathing transition and republishes the retained `state.breathing`
// flag through node_link (no queue: while offline the flag is kept and sent on
// the next CONNECT's online state).
void reportBreathTransition(bool active, const char* reason);

#ifdef CONFLICT_MQTT_ENABLED
conflict_voice::MqttNode g_mqtt;
bool g_mqttStarted = false;
bool g_lastWifiUp = false;
bool g_lastMqttUp = false;
bool g_reportedMqttState = false;

void onMqttCmd(conflict_voice::contract::CmdKind kind, bool active, void* ctx) {
    if (kind == conflict_voice::contract::CmdKind::Recording) {
        auto* det = static_cast<conflict_voice::ConflictDetector*>(ctx);
        if (det != nullptr) {
            det->setRecordingInProgress(active);
        }
        Serial.print("CMD: recording active=");
        Serial.println(active ? 1 : 0);
        return;
    }
    // Breathing guidance command (phone pause control).
    Serial.print("CMD: breathing active=");
    Serial.println(active ? 1 : 0);
    if (g_muted || isMuted()) {
        // Mute is the highest-priority device-level interrupt: ignore the
        // command and never cache it for later.
        Serial.println("BREATH: ignored reason=muted");
        return;
    }
    if (active) {
        if (g_breath.start(millis())) {
            reportBreathTransition(true, "cmd");
        }
    } else {
        if (g_breath.stop()) {
            reportBreathTransition(false, "cmd");
        }
    }
}

void netInit() {
    conflict_voice::MqttNodeConfig cfg;
    cfg.wifiSsid = CONFLICT_WIFI_SSID;
    cfg.wifiPass = CONFLICT_WIFI_PASS;
    cfg.host = CONFLICT_MQTT_HOST;
    cfg.port = static_cast<uint16_t>(CONFLICT_MQTT_PORT);
    cfg.pairId = CONFLICT_PAIR_ID;
    cfg.slot = CONFLICT_SLOT;
    cfg.clientId = CONFLICT_DEVICE_ID;
    if (!g_mqtt.begin(cfg)) {
        Serial.println("MQTT: begin FAILED (check config.h identifiers)");
        g_mqttStarted = false;
        return;
    }
    g_mqtt.setCmdCallback(&onMqttCmd, &g_detector);
    g_mqttStarted = true;
    Serial.print("MQTT: starting broker=");
    Serial.print(CONFLICT_MQTT_HOST);
    Serial.print(":");
    Serial.print(CONFLICT_MQTT_PORT);
    Serial.print(" pair=");
    Serial.print(CONFLICT_PAIR_ID);
    Serial.print(" slot=");
    Serial.println(CONFLICT_SLOT);
}

void netLoop() {
    if (!g_mqttStarted) {
        return;
    }
    g_mqtt.loop();
    const bool wifiUp = WiFi.status() == WL_CONNECTED;
    const bool mqttUp = g_mqtt.connected();
    if (!g_reportedMqttState || wifiUp != g_lastWifiUp ||
        mqttUp != g_lastMqttUp) {
        g_reportedMqttState = true;
        g_lastWifiUp = wifiUp;
        g_lastMqttUp = mqttUp;
        Serial.print("NET: wifi=");
        Serial.print(wifiUp ? "up" : "down");
        Serial.print(" mqtt=");
        Serial.println(mqttUp ? "up" : "down");
    }
}

bool publishConflict(const conflict_voice::ConflictEvent& ev, uint64_t timestampMs) {
    char eventId[conflict_voice::contract::kMaxEventIdLen + 1] = {};
    if (!conflict_voice::contract::buildEventId(
            eventId, sizeof(eventId), CONFLICT_PAIR_ID, CONFLICT_SLOT,
            timestampMs, ev.sequence)) {
        return false;
    }
    conflict_voice::contract::EventMessage msg;
    strncpy(msg.eventId, eventId, sizeof(msg.eventId) - 1);
    strncpy(msg.pairId, CONFLICT_PAIR_ID, sizeof(msg.pairId) - 1);
    strncpy(msg.slot, CONFLICT_SLOT, sizeof(msg.slot) - 1);
    msg.timestamp = timestampMs;
    msg.durationMs = ev.durationMs;
    msg.confidence = ev.confidence;
    char payload[conflict_voice::contract::kMaxPayloadLen + 1] = {};
    if (!conflict_voice::contract::buildEventPayload(payload, sizeof(payload), msg)) {
        return false;
    }
    const bool wasConnected = g_mqtt.connected();
    const bool accepted = g_mqtt.publishEvent(eventId, payload);
    Serial.print("MQTT: event id=");
    Serial.print(eventId);
    Serial.println(accepted ? " sent"
                            : (wasConnected ? " rejected" : " dropped(offline)"));
    return accepted;
}
#endif  // CONFLICT_MQTT_ENABLED

void reportBreathTransition(bool active, const char* reason) {
    Serial.print("BREATH: ");
    Serial.print(active ? "on" : "off");
    Serial.print(" reason=");
    Serial.println(reason);
#ifdef CONFLICT_MQTT_ENABLED
    (void)g_mqtt.setBreathing(active);
#else
    (void)reason;
#endif
}

conflict_voice::breathing::Visual currentVisual(uint32_t now) {
    conflict_voice::breathing::PolicyInput in;
    in.i2sReady = g_i2sReady;
    in.muted = g_muted;
    in.conflictHold = g_hasEvent && (now - g_lastEventMs < kEventLedHoldMs);
    in.breathing = g_breath.active();
    in.cooldown = g_detector.status().cooldown;
    return conflict_voice::breathing::selectVisual(in);
}

const char* visualName(conflict_voice::breathing::Visual visual) {
    using conflict_voice::breathing::Visual;
    switch (visual) {
        case Visual::Error: return "ERROR";
        case Visual::Off: return "OFF";
        case Visual::Conflict: return "CONFLICT";
        case Visual::Breathing: return "BREATHING";
        case Visual::Cooldown: return "COOLDOWN";
        case Visual::Listening: return "LISTENING";
    }
    return "?";
}

conflict_voice::LedState ledStateFor(conflict_voice::breathing::Visual visual) {
    using conflict_voice::breathing::Visual;
    switch (visual) {
        case Visual::Error: return conflict_voice::LedState::Error;
        case Visual::Off: return conflict_voice::LedState::Off;
        case Visual::Conflict: return conflict_voice::LedState::Conflict;
        case Visual::Cooldown: return conflict_voice::LedState::Cooldown;
        case Visual::Listening:
        case Visual::Breathing:  // handled by the breathing renderer
            break;
    }
    return conflict_voice::LedState::Listening;
}

void showLed(conflict_voice::breathing::Visual visual, uint32_t now) {
    using conflict_voice::breathing::Visual;
    if (visual == Visual::Breathing) {
        conflict_voice::breathing::renderBreathing(
            g_breath.elapsedMs(now), g_breath.config(), g_colors,
            conflict_voice::kPixelCount);
    } else {
        conflict_voice::renderPattern(ledStateFor(visual), now / kLedTickMs,
                                      g_colors, conflict_voice::kPixelCount);
    }
    g_panel.show(g_colors, conflict_voice::kPixelCount);
    if (!g_hasVisual || visual != g_lastVisual) {
        g_hasVisual = true;
        g_lastVisual = visual;
        Serial.print("LED: ");
        Serial.println(visualName(visual));
    }
}

void selfTest() {
    Serial.println("LED SELFTEST: begin");
    const Rgb red{255, 0, 0};
    const Rgb green{0, 255, 0};
    const Rgb blue{0, 0, 255};
    const Rgb off{0, 0, 0};

    const Rgb* frames[] = {&off, &red, &green, &blue, &off};
    const char* names[] = {"OFF", "RED", "GREEN", "BLUE", "OFF"};
    for (size_t f = 0; f < 5; ++f) {
        Serial.print("LED SELFTEST: ");
        Serial.println(names[f]);
        for (size_t i = 0; i < conflict_voice::kPixelCount; ++i) g_colors[i] = *frames[f];
        g_panel.show(g_colors, conflict_voice::kPixelCount);
        delay(kSelfTestStepMs);
    }

    // Chase: one lit pixel walking the matrix.
    Serial.println("LED SELFTEST: CHASE");
    for (size_t p = 0; p < conflict_voice::kPixelCount; ++p) {
        for (size_t i = 0; i < conflict_voice::kPixelCount; ++i) {
            g_colors[i] = (i == p) ? Rgb{255, 255, 255} : off;
        }
        g_panel.show(g_colors, conflict_voice::kPixelCount);
        delay(60);
    }
    g_panel.clear();
    Serial.println("LED SELFTEST: done");
}

uint16_t maxAbsMono(const int16_t* buf, size_t n) {
    uint16_t m = 0;
    for (size_t i = 0; i < n; ++i) {
        const int32_t v = buf[i];
        const uint32_t a = (v < 0) ? static_cast<uint32_t>(-v) : static_cast<uint32_t>(v);
        if (a > m) m = static_cast<uint16_t>(a);
    }
    return m;
}

void printDetectorStatus(uint64_t windowCount) {
    const conflict_voice::DetectorStatus st = g_detector.status();
    char line[224];
    snprintf(line, sizeof(line),
             "DET: windows=%llu baseDb=%.1f loudDb=%.1f floorDb=%.1f "
             "floorRefDb=%.1f rise=%d gate=%d alert=%d cd=%d rec=%d",
             static_cast<unsigned long long>(windowCount),
             static_cast<double>(st.baselineDb),
             static_cast<double>(st.loudnessDb),
             static_cast<double>(st.noiseFloorDb),
             static_cast<double>(st.noiseFloorRefDb), st.rmsRise ? 1 : 0,
             st.noiseFloorGate ? 1 : 0, st.alertActive ? 1 : 0,
             st.cooldown ? 1 : 0, st.recordingSuppressed ? 1 : 0);
    Serial.println(line);
}

void reportEmittedEvent(const conflict_voice::ConflictEvent& ev, uint32_t emitNow) {
    g_hasEvent = true;
    g_lastEventMs = emitNow;
    char line[160];
    snprintf(line, sizeof(line),
             "CONFLICT: seq=%lu startMs=%llu durationMs=%lu conf=%.3f",
             static_cast<unsigned long>(ev.sequence),
             static_cast<unsigned long long>(ev.startMs),
             static_cast<unsigned long>(ev.durationMs),
             static_cast<double>(ev.confidence));
    Serial.println(line);
    // A new conflict clears an active breathing session and shows the
    // existing Conflict alert pulse; re-entering needs a fresh active=true.
    if (g_breath.onConflict()) {
        reportBreathTransition(false, "conflict");
    }
#ifdef CONFLICT_MQTT_ENABLED
    publishConflict(ev, static_cast<uint64_t>(emitNow));
#endif
}

}  // namespace

void setup() {
    Serial.begin(115200);
    delay(200);
    pinMode(conflict_voice::pins::kMute, INPUT_PULLUP);

    Serial.println("=== conflict-voice node: hardware self-test ===");
    Serial.println("Board: ESP32-S3-WROOM-1-N16R8, I2S SCK=4 WS=5 SD=6, LED DIN=11, MUTE=0");

    g_panel.begin();
    selfTest();

    if (!g_source.begin()) {
        g_i2sReady = false;
        Serial.println("I2S init FAILED");
        for (size_t i = 0; i < conflict_voice::kPixelCount; ++i) {
            g_colors[i] = Rgb{80, 0, 0};
        }
        g_panel.show(g_colors, conflict_voice::kPixelCount);
    } else {
        g_i2sReady = true;
        Serial.println("I2S init OK");
    }

#ifdef CONFLICT_MQTT_ENABLED
    netInit();
#else
    Serial.println("MQTT: disabled (no include/config.h)");
#endif
}

void loop() {
    const uint32_t now = millis();

    // Session cap: parameterized in config.h (60 s short-test / 180 s target).
    // Expiry only ends the LED effect; the episode and recording are untouched.
    if (g_breath.poll(now)) {
        reportBreathTransition(false, "cap");
    }

#ifdef CONFLICT_MQTT_ENABLED
    netLoop();
#endif

    if (!g_i2sReady) {
        showLed(conflict_voice::breathing::Visual::Error, now);
        delay(200);
        return;
    }

    if (isMuted()) {
        // Keep draining DMA so unmute resumes with fresh audio.
        (void)g_source.read(g_raw, kCaptureWords);
        if (!g_muted) {
            g_muted = true;
            g_frontend.reset();
            g_detector.reset();
            g_hasEvent = false;
            Serial.println("STATE: MUTED (BOOT/GPIO0 held low)");
            // Mute is the highest-priority interrupt: clear any breathing
            // session and report breathing:false; release never auto-resumes.
            if (g_breath.onMuteEnter()) {
                reportBreathTransition(false, "mute");
            }
        }
        showLed(conflict_voice::breathing::Visual::Off, now);
        delay(kLoopDelayMs);
        return;
    }
    if (g_muted) {
        g_muted = false;
        g_breath.onMuteRelease();
        Serial.println("STATE: UNMUTED");
    }

    const size_t wordsRead = g_source.read(g_raw, kCaptureWords);
    const size_t frames = wordsRead / 2;
    size_t monoCount = 0;
    if (frames > 0) {
        monoCount = conflict_voice::framesToMono(
            g_raw, frames, g_mono, kCaptureWords / 2);
    }

    static uint32_t lastMicPrintMs = 0;
    static uint32_t lastDetPrintMs = 0;
    static uint64_t windowCount = 0;

    if (monoCount > 0) {
        conflict_voice::FeatureWindow wins[kMaxWindowsPerFeed];
        const size_t n = g_frontend.feed(g_mono, monoCount, wins,
                                         kMaxWindowsPerFeed);
        for (size_t i = 0; i < n; ++i) {
            ++windowCount;
            conflict_voice::ConflictEvent ev;
            if (g_detector.process(wins[i], &ev)) {
                reportEmittedEvent(ev, millis());
            }
        }

        if (now - lastMicPrintMs >= kMicPrintMs) {
            lastMicPrintMs = now;
            Serial.print("MIC: words=");
            Serial.print(wordsRead);
            Serial.print(" mono=");
            Serial.print(monoCount);
            Serial.print(" peak=");
            Serial.print(maxAbsMono(g_mono, monoCount));
            if (n > 0) {
                Serial.print(" rmsDb=");
                Serial.print(wins[n - 1].rmsDb, 1);
            }
            Serial.print(" speech=");
            Serial.println((n > 0 && wins[n - 1].speech) ? 1 : 0);
        }
    }

    if (now - lastDetPrintMs >= kDetPrintMs) {
        lastDetPrintMs = now;
        printDetectorStatus(windowCount);
    }

    showLed(currentVisual(now), now);
    delay(kLoopDelayMs);
}

#endif  // ARDUINO

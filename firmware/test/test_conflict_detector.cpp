#include "features/conflict_monitor/conflict_detector.h"

#include <cmath>
#include <cstdio>
#include <utility>
#include <vector>

namespace {

int g_checks = 0;
int g_failures = 0;

#define CHECK(cond)                                                       \
    do {                                                                  \
        ++g_checks;                                                       \
        if (cond) {                                                       \
            std::printf("PASS: %s\n", #cond);                             \
        } else {                                                          \
            ++g_failures;                                                 \
            std::printf("FAIL: %s (line %d)\n", #cond, __LINE__);         \
        }                                                                 \
    } while (false)

using conflict_voice::ConflictDetector;
using conflict_voice::ConflictEvent;
using conflict_voice::DetectorConfig;
using conflict_voice::DetectorStatus;
using conflict_voice::FeatureWindow;

constexpr uint32_t kWinMs = 50;
constexpr float kQuietDb = 60.0f;

DetectorConfig fastConfig() {
    DetectorConfig cfg;
    cfg.rmsMinMs = 200;       // 4 windows (short lead-in for fast tests)
    cfg.baselineWindowS = 4;  // 80 windows
    cfg.alertMinMs = 300;     // 6 windows
    cfg.cooldownMs = 1000;    // 20 windows
    return cfg;
}

struct Seg {
    uint32_t ms;
    float db;
};

void feedSegments(ConflictDetector& det, uint64_t& timeMs,
                  const std::vector<Seg>& segs,
                  std::vector<ConflictEvent>* events = nullptr) {
    for (const Seg& seg : segs) {
        for (uint32_t t = 0; t + kWinMs <= seg.ms; t += kWinMs) {
            FeatureWindow w;
            w.startMs = timeMs;
            w.durationMs = kWinMs;
            w.rmsDb = seg.db;
            w.pitchHz = 0.0f;
            w.speech = seg.db > -45.0f;
            w.turnStart = false;
            w.gapMs = 0;
            ConflictEvent ev;
            if (det.process(w, &ev) && events != nullptr) {
                events->push_back(ev);
            }
            timeMs += kWinMs;
        }
    }
}

std::vector<ConflictEvent> runSegments(const DetectorConfig& cfg,
                                       const std::vector<Seg>& segs,
                                       DetectorStatus* statusOut = nullptr) {
    ConflictDetector det(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;
    feedSegments(det, timeMs, segs, &events);
    if (statusOut != nullptr) {
        *statusOut = det.status();
    }
    return events;
}

void testEmitsAtAlertMinMs() {
    const DetectorConfig cfg = fastConfig();
    const auto events = runSegments(cfg, {{4000, kQuietDb}, {1000, 70.0f}});
    CHECK(events.size() == 1);
    if (!events.empty()) {
        CHECK(events[0].timestampMs == 4350);
        CHECK(events[0].startMs == 4050);
        CHECK(events[0].durationMs == 300);
        CHECK(events[0].sequence == 1);
        CHECK(events[0].confidence >= 0.5f && events[0].confidence <= 1.0f);
    }

    // A brief burst whose evidence never reaches alertMinMs emits nothing.
    const auto below =
        runSegments(cfg, {{4000, kQuietDb}, {200, 70.0f}, {1000, kQuietDb}});
    CHECK(below.empty());
}

void testStatusDuringSustainedEvidence() {
    ConflictDetector det(fastConfig());
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;
    feedSegments(det, timeMs, {{4000, kQuietDb}}, &events);
    feedSegments(det, timeMs, {{250, 70.0f}}, &events);
    CHECK(events.empty());  // emission is at 300 ms after evidence start
    const DetectorStatus st = det.status();
    CHECK(std::fabs(st.baselineDb - 60.0f) < 0.1f);
    CHECK(std::fabs(st.loudnessDb - 70.0f) < 0.2f);
    CHECK(std::fabs(st.noiseFloorDb - 60.0f) < 0.1f);
    CHECK(std::fabs(st.noiseFloorRefDb - 60.0f) < 0.1f);
    CHECK(st.rmsRise);
    CHECK(!st.noiseFloorGate);
    CHECK(st.alertActive);
    CHECK(!st.cooldown);
    CHECK(!st.recordingSuppressed);
}

void testNoiseFloorGateSuppressesRaisedFloor() {
    const DetectorConfig cfg = fastConfig();
    ConflictDetector det(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;

    // Quiet room baseline.
    feedSegments(det, timeMs, {{4000, kQuietDb}}, &events);
    CHECK(det.status().noiseFloorRefDb > 59.0f &&
          det.status().noiseFloorRefDb < 61.0f);

    // Room noise floor ramps up 8 dB over 8 s (slow enough that the 1 s
    // loudness mean does not jump +6 dB on its own), then stays elevated.
    std::vector<Seg> ramp;
    for (int i = 0; i < 160; ++i) {
        const float db =
            kQuietDb + 8.0f * static_cast<float>(i + 1) / 160.0f;
        ramp.push_back({kWinMs, db});
    }
    ramp.push_back({4500, 68.0f});
    feedSegments(det, timeMs, ramp, &events);
    CHECK(events.empty());

    const DetectorStatus raised = det.status();
    CHECK(std::fabs(raised.noiseFloorDb - 68.0f) < 0.2f);
    CHECK(std::fabs(raised.noiseFloorRefDb - 60.0f) < 0.5f);
    CHECK(raised.noiseFloorGate);

    // Loud voice while the floor is already raised: loudness rise is true but
    // the gate keeps suppressing, so no event is emitted.
    feedSegments(det, timeMs, {{1000, 76.0f}}, &events);
    CHECK(events.empty());
    const DetectorStatus loud = det.status();
    CHECK(loud.rmsRise);
    CHECK(loud.noiseFloorGate);
    CHECK(!loud.alertActive);

    // After the room returns to quiet for longer than the baseline window, the
    // floor and the gate recover and a normal loud burst triggers again.
    feedSegments(det, timeMs, {{4500, kQuietDb}}, &events);
    CHECK(!det.status().noiseFloorGate);
    feedSegments(det, timeMs, {{1000, 70.0f}}, &events);
    CHECK(events.size() == 1);
    if (!events.empty()) {
        CHECK(events[0].sequence == 1);
        CHECK(events[0].durationMs == 300);
    }
}

void testCooldownAndFreshSustain() {
    const DetectorConfig cfg = fastConfig();
    ConflictDetector det(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;

    // First event at 4350; cooldown ends at 5350.
    feedSegments(det, timeMs,
                 {{4000, kQuietDb}, {400, 70.0f}, {100, kQuietDb},
                  {700, 70.0f}, {400, kQuietDb}, {600, 70.0f}, {1000, kQuietDb}},
                 &events);
    CHECK(events.size() == 2);
    if (events.size() == 2) {
        CHECK(events[0].timestampMs == 4350);
        CHECK(events[0].sequence == 1);
        CHECK(events[1].timestampMs == 5950);
        CHECK(events[1].sequence == 2);
        CHECK(events[1].startMs == 5650);
        CHECK(events[1].durationMs == 300);
    }
    CHECK(!det.status().cooldown);
}

void testRecordingSuppression() {
    const DetectorConfig cfg = fastConfig();

    // Suppressed from the start: a full loud burst emits nothing.
    {
        ConflictDetector det(cfg);
        det.setRecordingInProgress(true);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        feedSegments(det, timeMs, {{4000, kQuietDb}, {1000, 70.0f}}, &events);
        CHECK(events.empty());
        CHECK(det.status().recordingSuppressed);
        CHECK(!det.status().alertActive);

        // Clearing suppression needs a fresh sustained window.
        feedSegments(det, timeMs, {{500, kQuietDb}}, &events);
        det.setRecordingInProgress(false);
        feedSegments(det, timeMs, {{1000, 70.0f}}, &events);
        CHECK(events.size() == 1);
        CHECK(events.size() == 1 && events[0].durationMs == 300);
    }

    // Recording started mid-evidence resets the timer; after clearing, a fresh
    // sustained window is required.
    {
        ConflictDetector det(cfg);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        feedSegments(det, timeMs, {{4000, kQuietDb}, {250, 70.0f}}, &events);
        CHECK(events.empty());
        det.setRecordingInProgress(true);
        feedSegments(det, timeMs, {{500, 70.0f}}, &events);
        CHECK(events.empty());
        det.setRecordingInProgress(false);
        feedSegments(det, timeMs, {{1000, 70.0f}}, &events);
        CHECK(events.size() == 1);
    }
}

void testInputValidationAndReset() {
    const DetectorConfig cfg = fastConfig();
    ConflictDetector det(cfg);
    ConflictEvent ev;

    FeatureWindow w;
    w.startMs = 0;
    w.durationMs = 0;
    w.rmsDb = kQuietDb;
    CHECK(!det.process(w, &ev));  // zero-duration rejected

    w.durationMs = kWinMs;
    CHECK(!det.process(w, &ev));  // valid first window
    w.startMs = 25;
    CHECK(!det.process(w, &ev));  // overlapping start rejected
    w.startMs = 0;
    CHECK(!det.process(w, &ev));  // duplicate/backwards rejected
    w.startMs = kWinMs;
    CHECK(!det.process(w, &ev));  // valid next window

    // Reset clears cooldown, rings and sequence; a fresh run emits sequence 1.
    ConflictDetector det2(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;
    feedSegments(det2, timeMs, {{4000, kQuietDb}, {1000, 70.0f}}, &events);
    CHECK(events.size() == 1);
    CHECK(det2.status().cooldown);
    det2.reset();
    CHECK(!det2.status().cooldown);
    CHECK(det2.status().noiseFloorRefDb == conflict_voice::kSilenceDb);

    timeMs = 0;
    events.clear();
    feedSegments(det2, timeMs, {{4000, kQuietDb}, {1000, 70.0f}}, &events);
    CHECK(events.size() == 1);
    if (!events.empty()) {
        CHECK(events[0].timestampMs == 4350);
        CHECK(events[0].sequence == 1);
    }
}

void testThresholdParameterization() {
    // +10 dB rise: default +6 dB fires, +12 dB does not.
    const DetectorConfig strict = [] {
        DetectorConfig cfg = fastConfig();
        cfg.rmsRiseDb = 12.0f;
        return cfg;
    }();
    CHECK(runSegments(strict, {{4000, kQuietDb}, {1000, 70.0f}}).empty());

    const DetectorConfig offGate = [] {
        DetectorConfig cfg = fastConfig();
        cfg.noiseFloorRiseDb = 0.0f;  // <= 0 disables the noise-floor gate
        return cfg;
    }();
    ConflictDetector det(offGate);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;
    feedSegments(det, timeMs, {{4000, kQuietDb}}, &events);
    std::vector<Seg> ramp;
    for (int i = 0; i < 160; ++i) {
        const float db =
            kQuietDb + 8.0f * static_cast<float>(i + 1) / 160.0f;
        ramp.push_back({kWinMs, db});
    }
    ramp.push_back({4500, 68.0f});
    feedSegments(det, timeMs, ramp, &events);
    CHECK(!det.status().noiseFloorGate);
}

}  // namespace

int main() {
    testEmitsAtAlertMinMs();
    testStatusDuringSustainedEvidence();
    testNoiseFloorGateSuppressesRaisedFloor();
    testCooldownAndFreshSustain();
    testRecordingSuppression();
    testInputValidationAndReset();
    testThresholdParameterization();

    std::printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}

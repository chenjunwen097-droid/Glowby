#include "features/conflict_monitor/sentinel_detector.h"

#include <cmath>
#include <cstdio>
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

using conflict_voice::ConflictEvent;
using conflict_voice::DetectorStatus;
using conflict_voice::FeatureWindow;
using conflict_voice::SentinelConfig;
using conflict_voice::SentinelDetector;
using conflict_voice::SentinelStatus;

constexpr uint32_t kWinMs = 50;
constexpr double kPi = 3.14159265358979323846;

// Quiet room floor in dBFS-like units (frontend speech gate is -45 dBFS).
constexpr float kQuietDb = -70.0f;

SentinelConfig fastConfig() {
    SentinelConfig cfg;
    cfg.rmsMinMs = 200;       // 4 windows (short lead-in for fast tests)
    cfg.baselineWindowS = 8;  // 160 windows: loud bursts stay below the median
    cfg.alertMinMs = 300;     // 6 windows
    cfg.cooldownMs = 1000;    // 20 windows
    cfg.speechGate.windowMs = 1000;  // 20 windows (1 Hz DFT resolution)
    return cfg;
}

struct Spec {
    float db;
    bool speech;
};

void appendSteady(std::vector<Spec>& out, uint32_t ms, float db, bool speech) {
    for (uint32_t t = 0; t + kWinMs <= ms; t += kWinMs) {
        out.push_back({db, speech});
    }
}

// Envelope: db(t) = baseDb + depthDb * (0.5 + 0.5*sin(2*pi*freqHz*t)).
// depthDb is the peak-to-valley swing; freqHz is the modulation rate.
void appendModulated(std::vector<Spec>& out, uint32_t ms, float baseDb,
                     float depthDb, float freqHz, bool speech) {
    for (uint32_t t = 0; t + kWinMs <= ms; t += kWinMs) {
        const double phase =
            2.0 * kPi * static_cast<double>(freqHz) *
            (static_cast<double>(t) / 1000.0);
        const float db = baseDb + depthDb * static_cast<float>(
                                          0.5 + 0.5 * std::sin(phase));
        out.push_back({db, speech});
    }
}

// Syllable-like loud speech: 4 Hz modulation, 8 dB peak-to-valley swing.
// Range -44..-36 dBFS -> all windows speech-flagged, 1 s mean ~ -40.5 dB.
void appendLoudSpeech(std::vector<Spec>& out, uint32_t ms) {
    appendModulated(out, ms, -44.0f, 8.0f, 4.0f, true);
}

void feedSpecs(SentinelDetector& det, uint64_t& timeMs,
               const std::vector<Spec>& specs,
               std::vector<ConflictEvent>* events) {
    for (const Spec& s : specs) {
        FeatureWindow w;
        w.startMs = timeMs;
        w.durationMs = kWinMs;
        w.rmsDb = s.db;
        w.pitchHz = 0.0f;
        w.speech = s.speech;
        w.turnStart = false;
        w.gapMs = 0;
        ConflictEvent ev;
        if (det.process(w, &ev) && events != nullptr) {
            events->push_back(ev);
        }
        timeMs += kWinMs;
    }
}

void testModulatedSpeechTriggers() {
    const SentinelConfig cfg = fastConfig();
    SentinelDetector det(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;

    std::vector<Spec> specs;
    appendSteady(specs, 4000, kQuietDb, false);
    appendLoudSpeech(specs, 1500);
    feedSpecs(det, timeMs, specs, &events);

    CHECK(events.size() == 1);
    if (events.size() == 1) {
        // Onset at 4000; the trailing 1 s gate opens once 13 loud windows
        // have accumulated (duty >= 0.5 and 3 syllable peaks) at 4600; after
        // 300 ms of sustained evidence the event is emitted at 4900.
        CHECK(events[0].timestampMs >= 4800);
        CHECK(events[0].timestampMs <= 5100);
        CHECK(events[0].startMs >= 4500);
        CHECK(events[0].startMs <= 4800);
        CHECK(events[0].durationMs >= 300);
        CHECK(events[0].sequence == 1);
        CHECK(events[0].confidence >= 0.5f && events[0].confidence <= 1.0f);
        std::printf("  [info] first event: startMs=%llu timestampMs=%llu\n",
                    static_cast<unsigned long long>(events[0].startMs),
                    static_cast<unsigned long long>(events[0].timestampMs));
    }
    const SentinelStatus st = det.status();
    CHECK(st.speechGate);
    CHECK(st.evidence);
    CHECK(st.modRatio >= 0.5f);
    CHECK(st.syllablePeaks >= 3);
    CHECK(st.cooldown);
    CHECK(!st.recordingSuppressed);

    // A brief loud burst shorter than gate window + sustain emits nothing.
    const auto below = [&] {
        SentinelDetector d2(cfg);
        uint64_t t = 0;
        std::vector<ConflictEvent> evs;
        std::vector<Spec> s;
        appendSteady(s, 4000, kQuietDb, false);
        appendLoudSpeech(s, 700);
        appendSteady(s, 1000, kQuietDb, false);
        feedSpecs(d2, t, s, &evs);
        return evs;
    }();
    CHECK(below.empty());
}

void testSteadyLoudNoiseRejectedBySpeechGate() {
    const SentinelConfig cfg = fastConfig();

    // Steady loud broadband noise: loudness rises, speech flag is set, but the
    // envelope is flat -> modulation ratio 0, no syllable peaks -> gate closed.
    {
        SentinelDetector det(cfg);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        std::vector<Spec> specs;
        appendSteady(specs, 4000, kQuietDb, false);
        appendSteady(specs, 2000, -40.0f, true);
        feedSpecs(det, timeMs, specs, &events);
        CHECK(events.empty());
        const SentinelStatus st = det.status();
        CHECK(st.rmsRise);
        CHECK(!st.noiseFloorGate);
        CHECK(st.speechDuty > 0.95f);
        CHECK(st.modRatio < 0.05f);
        CHECK(st.syllablePeaks == 0);
        CHECK(!st.speechGate);
        CHECK(!st.evidence);
        CHECK(!st.alertActive);
    }

    // Gate disabled -> behaves like the v1.0 simplified sentinel (fallback).
    {
        SentinelConfig fallback = cfg;
        fallback.speechGate.enable = false;
        SentinelDetector det(fallback);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        std::vector<Spec> specs;
        appendSteady(specs, 4000, kQuietDb, false);
        // 1.5 s loud: first event at 4300, cooldown ends 5300, no second event
        // before the burst ends at 5500.
        appendSteady(specs, 1500, -40.0f, true);
        feedSpecs(det, timeMs, specs, &events);
        CHECK(events.size() == 1);
        if (events.size() == 1) {
            CHECK(events[0].timestampMs == 4300);
        }
        const SentinelStatus st = det.status();
        CHECK(st.speechGate);
        CHECK(st.modRatio < 0.05f);
    }
}

void testSlowOutOfBandFluctuationRejected() {
    // 1 Hz surge (siren-like / slow swell): outside the 2-8 Hz syllabic band,
    // too few peaks per second -> gate stays closed.
    const SentinelConfig cfg = fastConfig();
    SentinelDetector det(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;
    std::vector<Spec> specs;
    appendSteady(specs, 4000, kQuietDb, false);
    appendModulated(specs, 2500, -46.0f, 10.0f, 1.0f, true);
    feedSpecs(det, timeMs, specs, &events);
    CHECK(events.empty());
    const SentinelStatus st = det.status();
    CHECK(st.rmsRise);
    CHECK(st.speechDuty > 0.95f);
    CHECK(st.modRatio < 0.15f);
    CHECK(st.syllablePeaks < 3);
    CHECK(!st.speechGate);
    CHECK(!st.evidence);
}

void testModulatedNonSpeechRejectedByDuty() {
    // 4 Hz modulated loud sound with speech=false (music / non-speech):
    // modulation and peaks are present, but speech duty is 0 -> gate closed.
    const SentinelConfig cfg = fastConfig();
    SentinelDetector det(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;
    std::vector<Spec> specs;
    appendSteady(specs, 4000, kQuietDb, false);
    appendModulated(specs, 2000, -44.0f, 8.0f, 4.0f, false);
    feedSpecs(det, timeMs, specs, &events);
    CHECK(events.empty());
    const SentinelStatus st = det.status();
    CHECK(st.modRatio >= 0.5f);
    CHECK(st.syllablePeaks >= 3);
    CHECK(st.speechDuty < 0.05f);
    CHECK(!st.speechGate);
}

void testNoiseFloorGateSuppressesRaisedFloor() {
    const SentinelConfig cfg = fastConfig();
    SentinelDetector det(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;

    std::vector<Spec> specs;
    appendSteady(specs, 4000, kQuietDb, false);
    // Slow floor ramp +8 dB over 8 s, then hold the raised floor long enough
    // to fill the baseline window.
    for (int i = 0; i < 160; ++i) {
        specs.push_back(
            {kQuietDb + 8.0f * static_cast<float>(i + 1) / 160.0f, false});
    }
    appendSteady(specs, 8500, -62.0f, false);
    feedSpecs(det, timeMs, specs, &events);
    CHECK(events.empty());
    const SentinelStatus raised = det.status();
    CHECK(std::fabs(raised.noiseFloorDb - (-62.0f)) < 0.2f);
    CHECK(std::fabs(raised.noiseFloorRefDb - kQuietDb) < 0.5f);
    CHECK(raised.noiseFloorGate);

    // Loud speech-like signal while the floor is raised: rise + speech gate
    // both true, but the noise-floor gate suppresses emission.
    std::vector<Spec> loud;
    appendModulated(loud, 1500, -52.0f, 8.0f, 4.0f, true);
    feedSpecs(det, timeMs, loud, &events);
    CHECK(events.empty());
    const SentinelStatus loudSt = det.status();
    CHECK(loudSt.rmsRise);
    CHECK(loudSt.noiseFloorGate);
    CHECK(loudSt.speechGate);
    CHECK(loudSt.evidence == false);
    CHECK(!loudSt.alertActive);

    // Quiet room for longer than the baseline window: floor and gate recover,
    // then a normal loud speech burst triggers.
    std::vector<Spec> recover;
    appendSteady(recover, 9000, kQuietDb, false);
    feedSpecs(det, timeMs, recover, &events);
    CHECK(!det.status().noiseFloorGate);

    std::vector<Spec> burst;
    appendLoudSpeech(burst, 1500);
    feedSpecs(det, timeMs, burst, &events);
    CHECK(events.size() == 1);
    if (events.size() == 1) {
        CHECK(events[0].sequence == 1);
        CHECK(events[0].durationMs >= 300);
    }
}

void testCooldownAndFreshSustain() {
    const SentinelConfig cfg = fastConfig();
    SentinelDetector det(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;

    std::vector<Spec> specs;
    appendSteady(specs, 4000, kQuietDb, false);
    appendLoudSpeech(specs, 1500);          // event 1 (~5200)
    appendSteady(specs, 1000, kQuietDb, false);  // let cooldown expire
    appendLoudSpeech(specs, 1500);          // event 2 after fresh sustain
    feedSpecs(det, timeMs, specs, &events);

    CHECK(events.size() == 2);
    if (events.size() == 2) {
        CHECK(events[0].sequence == 1);
        CHECK(events[1].sequence == 2);
        CHECK(events[1].timestampMs > events[0].timestampMs);
        CHECK(events[1].durationMs >= 300);
        CHECK(events[1].startMs >= events[0].timestampMs);
    }

    // Continued loud speech re-triggers only after the cooldown expires: the
    // rate limit is one event per cooldownMs, never two within it.
    SentinelDetector det2(cfg);
    uint64_t t2 = 0;
    std::vector<ConflictEvent> ev2;
    std::vector<Spec> s2;
    appendSteady(s2, 4000, kQuietDb, false);
    appendLoudSpeech(s2, 2500);  // covers first event + cooldown + re-trigger
    feedSpecs(det2, t2, s2, &ev2);
    CHECK(ev2.size() == 2);
    if (ev2.size() == 2) {
        CHECK(ev2[1].timestampMs - ev2[0].timestampMs >= cfg.cooldownMs);
        CHECK(ev2[1].sequence == 2);
    }
}

void testRecordingSuppression() {
    const SentinelConfig cfg = fastConfig();

    // Suppressed from the start: full loud burst emits nothing.
    {
        SentinelDetector det(cfg);
        det.setRecordingInProgress(true);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        std::vector<Spec> specs;
        appendSteady(specs, 4000, kQuietDb, false);
        appendLoudSpeech(specs, 1500);
        feedSpecs(det, timeMs, specs, &events);
        CHECK(events.empty());
        CHECK(det.status().recordingSuppressed);
        CHECK(!det.status().alertActive);

        // Clearing suppression needs a fresh sustained window.
        std::vector<Spec> after;
        appendSteady(after, 500, kQuietDb, false);
        feedSpecs(det, timeMs, after, &events);
        det.setRecordingInProgress(false);
        std::vector<Spec> burst;
        appendLoudSpeech(burst, 1500);
        feedSpecs(det, timeMs, burst, &events);
        CHECK(events.size() == 1);
        if (events.size() == 1) {
            CHECK(events[0].durationMs >= 300);
        }
    }

    // Recording starts mid-evidence: timer resets; after clearing, the full
    // alertMinMs must accumulate again.
    {
        SentinelDetector det(cfg);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        std::vector<Spec> specs;
        appendSteady(specs, 4000, kQuietDb, false);
        appendLoudSpeech(specs, 750);  // gate opens, 150 ms into sustain
        feedSpecs(det, timeMs, specs, &events);
        CHECK(events.empty());
        det.setRecordingInProgress(true);
        std::vector<Spec> mid;
        appendLoudSpeech(mid, 600);
        feedSpecs(det, timeMs, mid, &events);
        CHECK(events.empty());
        CHECK(!det.status().alertActive);
        det.setRecordingInProgress(false);
        std::vector<Spec> resume;
        appendLoudSpeech(resume, 600);
        feedSpecs(det, timeMs, resume, &events);
        CHECK(events.size() == 1);
        if (events.size() == 1) {
            CHECK(events[0].durationMs == 300);
        }
    }
}

void testGateBranchesIndependently() {
    // Modulation branch only (peaks effectively disabled).
    {
        SentinelConfig cfg = fastConfig();
        cfg.speechGate.syllableMinCount = 1000;
        SentinelDetector det(cfg);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        std::vector<Spec> specs;
        appendSteady(specs, 4000, kQuietDb, false);
        appendLoudSpeech(specs, 1500);
        feedSpecs(det, timeMs, specs, &events);
        CHECK(events.size() == 1);
        CHECK(det.status().speechGate);
    }

    // Syllable-peak branch only (modulation threshold above 1 disables it).
    {
        SentinelConfig cfg = fastConfig();
        cfg.speechGate.modRatioMin = 2.0f;
        SentinelDetector det(cfg);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        std::vector<Spec> specs;
        appendSteady(specs, 4000, kQuietDb, false);
        appendLoudSpeech(specs, 1500);
        feedSpecs(det, timeMs, specs, &events);
        CHECK(events.size() == 1);
        CHECK(det.status().syllablePeaks >= 3);
    }

    // Both branches disabled -> gate can never open.
    {
        SentinelConfig cfg = fastConfig();
        cfg.speechGate.modRatioMin = 2.0f;
        cfg.speechGate.syllableMinCount = 1000;
        SentinelDetector det(cfg);
        uint64_t timeMs = 0;
        std::vector<ConflictEvent> events;
        std::vector<Spec> specs;
        appendSteady(specs, 4000, kQuietDb, false);
        appendLoudSpeech(specs, 1500);
        feedSpecs(det, timeMs, specs, &events);
        CHECK(events.empty());
        const SentinelStatus st = det.status();
        CHECK(st.rmsRise);
        CHECK(!st.speechGate);
        CHECK(!st.evidence);
    }
}

void testInputValidationResetAndConfidence() {
    const SentinelConfig cfg = fastConfig();
    SentinelDetector det(cfg);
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

    // Reset clears cooldown, rings, gate and sequence.
    SentinelDetector det2(cfg);
    uint64_t timeMs = 0;
    std::vector<ConflictEvent> events;
    std::vector<Spec> specs;
    appendSteady(specs, 4000, kQuietDb, false);
    appendLoudSpeech(specs, 1500);
    feedSpecs(det2, timeMs, specs, &events);
    CHECK(events.size() == 1);
    CHECK(det2.status().cooldown);
    det2.reset();
    CHECK(!det2.status().cooldown);
    CHECK(det2.status().noiseFloorRefDb == conflict_voice::kSilenceDb);
    CHECK(det2.status().speechDuty == 0.0f);
    CHECK(det2.status().modRatio == 0.0f);
    CHECK(det2.status().syllablePeaks == 0);
    CHECK(!det2.status().speechGate);

    timeMs = 0;
    events.clear();
    feedSpecs(det2, timeMs, specs, &events);
    CHECK(events.size() == 1);
    if (events.size() == 1) {
        CHECK(events[0].timestampMs >= 4800);
        CHECK(events[0].timestampMs <= 5100);
        CHECK(events[0].sequence == 1);
    }

    // Quiet baseline status: gate closed, no evidence.
    {
        SentinelDetector d(cfg);
        uint64_t t = 0;
        std::vector<ConflictEvent> evs;
        std::vector<Spec> s;
        appendSteady(s, 4000, kQuietDb, false);
        feedSpecs(d, t, s, &evs);
        const SentinelStatus st = d.status();
        CHECK(evs.empty());
        CHECK(st.speechDuty == 0.0f);
        CHECK(st.modRatio == 0.0f);
        CHECK(st.syllablePeaks == 0);
        CHECK(!st.speechGate);
        CHECK(!st.evidence);
        // Drop-in compatibility: base status is assignable (slicing).
        const DetectorStatus base = st;
        CHECK(std::fabs(base.baselineDb - kQuietDb) < 0.1f);
    }

    // Confidence is the pure loudness-rise margin: a smaller rise (still above
    // +6 dB) yields a lower score than a larger rise.
    const auto confFor = [&](float baseDb) {
        SentinelConfig c = cfg;
        c.speechGate.syllableFloorDb = -65.0f;  // allow quiet modulated speech
        SentinelDetector d(c);
        uint64_t t = 0;
        std::vector<ConflictEvent> evs;
        std::vector<Spec> s;
        appendSteady(s, 4000, kQuietDb, false);
        appendModulated(s, 1500, baseDb, 8.0f, 4.0f, true);
        feedSpecs(d, t, s, &evs);
        CHECK(evs.size() == 1);
        return evs.empty() ? -1.0f : evs[0].confidence;
    };
    const float confLowRise = confFor(-65.0f);   // ~ +10 dB mean rise
    const float confHighRise = confFor(-62.0f);  // ~ +13 dB mean rise
    std::printf("  [info] confidence: lowRise=%.3f highRise=%.3f\n",
                static_cast<double>(confLowRise),
                static_cast<double>(confHighRise));
    CHECK(confLowRise >= 0.5f && confLowRise <= 1.0f);
    CHECK(confHighRise >= 0.5f && confHighRise <= 1.0f);
    CHECK(confHighRise > confLowRise);
}

}  // namespace

int main() {
    testModulatedSpeechTriggers();
    testSteadyLoudNoiseRejectedBySpeechGate();
    testSlowOutOfBandFluctuationRejected();
    testModulatedNonSpeechRejectedByDuty();
    testNoiseFloorGateSuppressesRaisedFloor();
    testCooldownAndFreshSustain();
    testRecordingSuppression();
    testGateBranchesIndependently();
    testInputValidationResetAndConfidence();

    std::printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}

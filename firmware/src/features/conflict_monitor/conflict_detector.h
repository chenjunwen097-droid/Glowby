#ifndef CONFLICT_VOICE_CONFLICT_DETECTOR_H
#define CONFLICT_VOICE_CONFLICT_DETECTOR_H

#include <stddef.h>
#include <stdint.h>

#include "features/conflict_monitor/feature_window.h"

namespace conflict_voice {

// Direct sentinel trigger configuration (simplified V1: no second-stage
// verification; the sentinel emits the existing metadata-only conflict event
// directly). Group A values are initial calibration parameters, not acceptance
// values; group B are fixed design constants.
struct DetectorConfig {
    // --- A. calibratable initial parameters (NOT acceptance values) ---
    float rmsRiseDb = 6.0f;            // TH_RMS_RISE_DB
    uint32_t rmsMinMs = 1000;          // T_RMS_MIN_MS (sustained loudness mean)
    uint32_t baselineWindowS = 30;     // W_BASELINE_S (30-60 s rolling window)
    float noiseFloorPct = 10.0f;       // TH_NOISE_FLOOR_PCT (low percentile)
    float noiseFloorRiseDb = 6.0f;     // TH_NOISE_FLOOR_RISE_DB (<= 0 disables gate)
    uint32_t alertMinMs = 3000;        // T_ALERT_MIN_MS (2-3 s sustain)
    uint32_t cooldownMs = 60000;       // T_ALERT_COOLDOWN_MS (rate limit)

    // --- B. fixed design constants (agreed spec) ---
    // Metadata-only output (no audio/transcript); recording suppresses emission.
};

// One emitted conflict episode. Metadata only — no audio, no transcript.
struct ConflictEvent {
    uint64_t startMs = 0;      // start of sustained loudness-rise evidence
    uint64_t timestampMs = 0;  // detection time (stream time)
    uint32_t durationMs = 0;   // sustained evidence duration (>= alertMinMs)
    float confidence = 0.0f;   // 0..1 evidence score
    uint32_t sequence = 0;     // monotonic episode sequence (1-based)
};

struct DetectorStatus {
    float baselineDb = kSilenceDb;      // rolling median over baseline window
    float loudnessDb = kSilenceDb;      // 1 s mean power in dB
    float noiseFloorDb = kSilenceDb;    // baseline window low percentile
    float noiseFloorRefDb = kSilenceDb; // lower-envelope reference floor
    bool rmsRise = false;               // loudness rise evidence active
    bool noiseFloorGate = false;        // true = floor rose with loudness -> suppress
    bool alertActive = false;           // sustained alert timer running
    bool cooldown = false;              // inside post-alert cooldown
    bool recordingSuppressed = false;   // phone recording in progress
};

constexpr size_t kDetectorBaselineCap = 1200;  // 60 s at 50 ms windows
constexpr size_t kDetectorLoudnessCap = 128;   // covers rmsMinMs up to 6.4 s

class ConflictDetector {
public:
    explicit ConflictDetector(const DetectorConfig& cfg = DetectorConfig());

    // Feed one feature window (monotonic startMs). Returns true and fills
    // `out` when a conflict episode is emitted on this window.
    bool process(const FeatureWindow& w, ConflictEvent* out = nullptr);

    // Phone-recording-in-progress suppression: while set, no events are
    // emitted and the sustained alert timer does not accumulate.
    void setRecordingInProgress(bool active);

    void reset();

    DetectorStatus status() const;
    const DetectorConfig& config() const { return cfg_; }

private:
    struct TimedDb {
        uint64_t endMs = 0;
        float db = 0.0f;
    };
    struct TimedPower {
        uint64_t endMs = 0;
        double power = 0.0;
    };

    void baselineEvict(uint64_t now);
    void baselinePush(uint64_t endMs, float db);
    double baselinePercentile(float pct) const;

    void loudEvict(uint64_t now);
    void loudPush(uint64_t endMs, double power);
    double loudMeanPower() const;

    DetectorConfig cfg_;

    // Rolling baseline (median + low-percentile noise floor over baselineWindowS).
    TimedDb baselineRing_[kDetectorBaselineCap];
    float baselineSorted_[kDetectorBaselineCap] = {};
    size_t baselineHead_ = 0;
    size_t baselineCount_ = 0;

    // Sustained loudness ring (mean power over rmsMinMs).
    TimedPower loudRing_[kDetectorLoudnessCap];
    size_t loudHead_ = 0;
    size_t loudCount_ = 0;

    bool initialized_ = false;
    uint64_t streamStartMs_ = 0;
    uint64_t lastEndMs_ = 0;

    double baselineDb_ = kSilenceDb;
    double loudnessDb_ = kSilenceDb;
    double noiseFloorDb_ = kSilenceDb;
    double noiseFloorRefDb_ = kSilenceDb;
    bool floorRefSet_ = false;

    bool rmsRiseActive_ = false;
    bool floorGateActive_ = false;

    // Episode / cooldown state.
    uint64_t cooldownEndMs_ = 0;
    bool alertActive_ = false;
    uint64_t alertStartMs_ = 0;
    uint32_t sequence_ = 0;
    bool recording_ = false;
};

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_CONFLICT_DETECTOR_H

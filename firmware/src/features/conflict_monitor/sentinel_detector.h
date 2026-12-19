#ifndef CONFLICT_VOICE_SENTINEL_DETECTOR_H
#define CONFLICT_VOICE_SENTINEL_DETECTOR_H

#include <stddef.h>
#include <stdint.h>

#include "features/conflict_monitor/conflict_detector.h"
#include "features/conflict_monitor/feature_window.h"

namespace conflict_voice {

// Speech-likeness gate (the "voice-likeness main gate" of the simplified V1
// sentinel). The gate passes when the trailing `windowMs` looks like speech:
//   speech duty >= speechDutyMin
//   AND ( (modRatio >= modRatioMin AND syllablePeaks >= modMinPeaks)
//         OR syllablePeaks >= syllableMinCount )
//
// modMinPeaks (default 2) rejects a single onset step: a quiet->loud step is
// broadband and briefly inflates the 2-8 Hz ratio, but produces only one
// envelope peak. syllableMinCount is 3 rather than 4 because a peak falling on
// the edge of the trailing window is not counted.
//
// The envelope is the per-window `FeatureWindow::rmsDb` sequence (20 Hz at the
// v1 50 ms cadence). 2-8 Hz syllabic modulation is below the 10 Hz Nyquist
// limit, so the 20 Hz stream is usable without a new frontend; the modulation
// ratio is a direct DFT over the trailing ring (no FFT library, no allocation).
//
// All numeric values are initial calibration parameters, NOT acceptance values.
struct SpeechGateConfig {
    // false -> gate always open: behaves like the v1.0 simplified sentinel
    // (loudness rise + noise-floor gate + sustain only). Useful as an A/B
    // fallback and to keep old behaviour reproducible.
    bool enable = true;

    uint32_t windowMs = 1000;         // trailing evaluation window (1 s)
    float speechDutyMin = 0.5f;       // fraction of windows flagged speech
    float modBandLowHz = 2.0f;        // syllabic modulation band low edge
    float modBandHighHz = 8.0f;       // syllabic modulation band high edge
    float modRatioMin = 0.30f;        // band power / envelope variance; > 1 disables this branch
    float modMinVarianceDb2 = 0.25f;  // below this the envelope is "flat" -> ratio 0
    float syllablePeakPromDb = 2.0f;  // prominence above the lower neighbour (valley side)
    uint32_t syllableMinSepMs = 150;  // minimum spacing between counted peaks
    uint32_t syllableMinCount = 3;    // peaks needed for the peak-only branch
    uint32_t modMinPeaks = 2;         // peaks also required by the modulation branch
    float syllableFloorDb = -50.0f;   // peaks below this level are ignored
};

// Extends the v1.0 DetectorConfig so every existing loudness/noise-floor knob
// keeps its name and default; only the gate section is new.
struct SentinelConfig : DetectorConfig {
    SpeechGateConfig speechGate;
};

// Extends DetectorStatus with gate telemetry. A plain `DetectorStatus` can be
// assigned from this (slicing) for drop-in call sites.
struct SentinelStatus : DetectorStatus {
    float speechDuty = 0.0f;    // speech-flagged fraction in the gate window
    float modRatio = 0.0f;      // 0..1 envelope modulation ratio in band
    uint32_t syllablePeaks = 0; // syllable-like peaks in the gate window
    bool speechGate = false;    // speech-likeness gate currently open
    bool evidence = false;      // rmsRise && !noiseFloorGate && speechGate
};

constexpr size_t kSentinelGateCap = 128;  // 6.4 s at 50 ms windows

// Simplified V1 sentinel detector:
//
//   alert = loudness rise (1 s mean power vs rolling median >= rmsRiseDb)
//           AND !noise-floor gate (low-percentile floor not rising with it)
//           AND speech-likeness gate (modulation / syllable peaks, see above)
//           AND sustained >= alertMinMs
//
// No corroboration score (F0 / speech-rate baselines) is computed; confidence
// is the pure loudness-rise margin, a ranking/telemetry score, not a
// probability. Same FeatureWindow input, same ConflictEvent output and same
// method names as ConflictDetector, so it can replace it by changing only the
// type at the composition root.
//
// Known limits (recorded, not defects): TV/radio speech and rhythmic music in
// the 2-8 Hz band can open the gate (phone verification / user confirmation
// still applies); sustained flat screams slower than 2 Hz may not produce
// enough modulation or syllable peaks and can be missed.
//
// All ring buffers are fixed-size members: allocate instances as file-scope
// statics, never as stack locals (same 8 KB loopTask stack constraint as
// ConflictDetector).
class SentinelDetector {
public:
    explicit SentinelDetector(const SentinelConfig& cfg = SentinelConfig());

    // Feed one feature window (monotonic startMs). Returns true and fills
    // `out` when a conflict episode is emitted on this window.
    bool process(const FeatureWindow& w, ConflictEvent* out = nullptr);

    // Phone-recording-in-progress suppression: while set, no events are
    // emitted and the sustained alert timer does not accumulate.
    void setRecordingInProgress(bool active);

    void reset();

    SentinelStatus status() const;
    const SentinelConfig& config() const { return cfg_; }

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

    void gateEvict(uint64_t now);
    void gatePush(uint64_t endMs, float db, bool speech);
    void evaluateSpeechGate(uint64_t now, uint32_t windowMs);
    double modulationRatio(uint32_t windowMs) const;
    uint32_t countSyllablePeaks(uint32_t windowMs) const;

    SentinelConfig cfg_;

    // Rolling baseline (median + low-percentile noise floor over baselineWindowS).
    TimedDb baselineRing_[kDetectorBaselineCap];
    float baselineSorted_[kDetectorBaselineCap] = {};
    size_t baselineHead_ = 0;
    size_t baselineCount_ = 0;

    // Sustained loudness ring (mean power over rmsMinMs).
    TimedPower loudRing_[kDetectorLoudnessCap];
    size_t loudHead_ = 0;
    size_t loudCount_ = 0;

    // Speech-likeness gate ring (trailing gate window of rmsDb + speech flag).
    uint64_t gateEndMs_[kSentinelGateCap] = {};
    float gateDb_[kSentinelGateCap] = {};
    bool gateSpeech_[kSentinelGateCap] = {};
    size_t gateHead_ = 0;
    size_t gateCount_ = 0;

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
    double speechDuty_ = 0.0;
    double modRatio_ = 0.0;
    uint32_t syllablePeaks_ = 0;
    bool speechGateActive_ = false;
    bool evidence_ = false;

    // Episode / cooldown state.
    uint64_t cooldownEndMs_ = 0;
    bool alertActive_ = false;
    uint64_t alertStartMs_ = 0;
    uint32_t sequence_ = 0;
    bool recording_ = false;
};

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_SENTINEL_DETECTOR_H

#ifndef CONFLICT_VOICE_FEATURE_FRONTEND_H
#define CONFLICT_VOICE_FEATURE_FRONTEND_H

#include <stddef.h>
#include <stdint.h>

#include "features/conflict_monitor/feature_window.h"

namespace conflict_voice {

// Frontend engineering settings. speechGateDbfs is a calibration candidate
// (device-gain dependent) and must be tuned against measured microphone data.
struct FrontendConfig {
    uint32_t sampleRateHz = 16000;
    uint32_t windowMs = 50;
    float speechGateDbfs = -45.0f;
};

// Pure PCM -> FeatureWindow adapter. Emits non-overlapping windows at a fixed
// cadence. Voice activity is energy-gated; turn starts and the preceding
// silence gap are derived from activity transitions. pitchHz is not estimated
// in v1 and stays 0 (auxiliary feature, reserved for calibration).
class AcousticFrontend {
public:
    static constexpr size_t kMaxWindowSamples = 4096;

    explicit AcousticFrontend(const FrontendConfig& cfg = FrontendConfig());

    // Feed mono int16 samples. Completed windows are written to `out` (up to
    // `outCap`); returns the number of windows emitted. Windows beyond
    // `outCap` in a single call are discarded; callers pass enough space.
    size_t feed(const int16_t* samples, size_t count,
                FeatureWindow* out, size_t outCap);

    void reset();

    uint32_t windowMs() const { return windowMs_; }

private:
    void emitWindow(FeatureWindow* out);

    FrontendConfig cfg_;
    uint32_t windowMs_ = 50;
    size_t windowSamples_ = 800;
    int16_t frame_[kMaxWindowSamples] = {};
    size_t filled_ = 0;
    uint64_t windowsEmitted_ = 0;

    bool speechActive_ = false;
    bool seenSpeech_ = false;
    int32_t silenceMs_ = 0;
};

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_FEATURE_FRONTEND_H

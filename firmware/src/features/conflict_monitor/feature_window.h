#ifndef CONFLICT_VOICE_FEATURE_WINDOW_H
#define CONFLICT_VOICE_FEATURE_WINDOW_H

#include <stdint.h>

namespace conflict_voice {

// One acoustic descriptor window (v1 cadence: 50 ms). Produced by the pure
// AcousticFrontend from mono 16 kHz PCM and consumed by ConflictDetector.
// All times are milliseconds relative to the start of the stream.
struct FeatureWindow {
    uint64_t startMs = 0;      // window start time
    uint32_t durationMs = 0;   // window length (50 ms in v1)
    float rmsDb = -120.0f;     // 20*log10(rms / 32768), dBFS-like scale
    float pitchHz = 0.0f;      // F0 estimate; 0 = unvoiced/not estimated (auxiliary)
    bool speech = false;       // speech activity in this window
    bool turnStart = false;    // first window of a new speech turn
    int32_t gapMs = 0;         // silence gap before this turn; <= 0 = latch/overlap
};

constexpr float kSilenceDb = -120.0f;

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_FEATURE_WINDOW_H

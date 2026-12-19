#ifndef CONFLICT_VOICE_PCM_FEATURES_H
#define CONFLICT_VOICE_PCM_FEATURES_H

#include <stddef.h>
#include <stdint.h>

namespace conflict_voice {

enum class Channel { Left, Right };

// Baseline-to-be-calibrated starting values. Later slices tune gain and
// high-pass; the first slice only exercises bit extraction and channel choice.
struct PcmBaseline {
    float gain = 11.5f;
    float highPassHz = 180.0f;
    uint32_t sampleRateHz = 16000;
};

// Baseline-to-be-calibrated extraction width (high 16 bits of a 32-bit word).
constexpr int kHigh16Shift = 16;

Channel selectChannelByEnergy(const int32_t* interleaved, size_t frameCount);

int16_t extractHigh16(int32_t sample);

size_t framesToMono(const int32_t* interleaved, size_t frameCount,
                    int16_t* out, size_t outCap);

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_PCM_FEATURES_H

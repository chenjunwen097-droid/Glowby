#include "features/conflict_monitor/pcm_features.h"

#include <limits>

namespace conflict_voice {
namespace {

// A single int32_t squared fits in int64_t (INT32_MIN^2 = 2^62 < INT64_MAX),
// but the running sum can overflow. Saturate at INT64_MAX instead of invoking
// signed-overflow UB, which would wrap negative and invert channel choice.
int64_t satAddSquare(int64_t acc, int32_t sample) {
    const int64_t v = static_cast<int64_t>(sample);
    const int64_t sq = v * v;
    if (sq > std::numeric_limits<int64_t>::max() - acc) {
        return std::numeric_limits<int64_t>::max();
    }
    return acc + sq;
}

}  // namespace

Channel selectChannelByEnergy(const int32_t* interleaved, size_t frameCount) {
    if (interleaved == nullptr || frameCount == 0) {
        return Channel::Left;
    }

    int64_t leftEnergy = 0;
    int64_t rightEnergy = 0;
    for (size_t i = 0; i < frameCount; ++i) {
        leftEnergy = satAddSquare(leftEnergy, interleaved[2 * i]);
        rightEnergy = satAddSquare(rightEnergy, interleaved[2 * i + 1]);
    }

    // A tie deterministically resolves to the left channel.
    return (rightEnergy > leftEnergy) ? Channel::Right : Channel::Left;
}

int16_t extractHigh16(int32_t sample) {
    return static_cast<int16_t>(sample >> kHigh16Shift);
}

size_t framesToMono(const int32_t* interleaved, size_t frameCount,
                    int16_t* out, size_t outCap) {
    if (interleaved == nullptr || out == nullptr || frameCount == 0 || outCap == 0) {
        return 0;
    }

    const size_t count = (frameCount < outCap) ? frameCount : outCap;
    const Channel channel = selectChannelByEnergy(interleaved, frameCount);
    const size_t offset = (channel == Channel::Right) ? 1u : 0u;
    for (size_t i = 0; i < count; ++i) {
        out[i] = extractHigh16(interleaved[2 * i + offset]);
    }
    return count;
}

}  // namespace conflict_voice

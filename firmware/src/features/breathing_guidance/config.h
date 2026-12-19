#ifndef CONFLICT_VOICE_BREATHING_CONFIG_H
#define CONFLICT_VOICE_BREATHING_CONFIG_H

#include <stdint.h>

namespace conflict_voice {
namespace breathing {

// Parameter table for breathing guidance (pure, no Arduino dependency).
// Values are initial baselines; calibrate/confirm on real hardware before
// treating them as acceptance values (docs/agents/testing.md BG-2/BG-5).

// 4 s inhale / 6 s exhale baseline.
constexpr uint32_t kInhaleMs = 4000;
constexpr uint32_t kExhaleMs = 6000;

// Session cap: initial short-test value 60 s; product target 180 s.
constexpr uint32_t kCapMsShortTest = 60000;
constexpr uint32_t kCapMsProductTarget = 180000;

// Peak pixel channel intensity (0..255 scale): <= ~25 % of 255. The panel
// adapter keeps its own global setBrightness(64) cap unchanged.
constexpr uint8_t kPeakLevel = 64;

struct BreathingConfig {
    uint32_t inhaleMs = kInhaleMs;
    uint32_t exhaleMs = kExhaleMs;
    uint32_t capMs = kCapMsShortTest;
    uint8_t peakLevel = kPeakLevel;
};

// Warm amber (R dominant, G mid, B low) from a 0..255 intensity. Kept as a
// shared pure helper so render and tests use the same channel mapping.
inline void amberChannels(uint8_t intensity, uint8_t* r, uint8_t* g, uint8_t* b) {
    const uint16_t v = intensity;
    if (r != nullptr) *r = static_cast<uint8_t>(v);
    if (g != nullptr) *g = static_cast<uint8_t>((v * 3u) / 5u);
    if (b != nullptr) *b = static_cast<uint8_t>(v / 8u);
}

}  // namespace breathing
}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_BREATHING_CONFIG_H

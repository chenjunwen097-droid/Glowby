#include "features/breathing_guidance/render.h"

namespace conflict_voice {
namespace breathing {
namespace {

// Radial wave timing in per-mille of each phase (1000 = full phase).
constexpr uint32_t kPerMille = 1000;
// Fraction of the phase (per-mille of the wave offset) each pixel stays dark
// before it starts lighting on inhale; the remaining part is its fade window.
constexpr uint32_t kLeadSpan = 700;
constexpr uint32_t kFadeSpan = kPerMille - kLeadSpan;  // 300

uint32_t minU32(uint32_t a, uint32_t b) { return a < b ? a : b; }

// Chebyshev distance from the matrix centre on the 5x5 grid, 0..2.
uint32_t centreDistance(size_t index) {
    const int row = static_cast<int>(index / 5);
    const int col = static_cast<int>(index % 5);
    const int dr = (row > 2) ? (row - 2) : (2 - row);
    const int dc = (col > 2) ? (col - 2) : (2 - col);
    return static_cast<uint32_t>(dr > dc ? dr : dc);
}

// Intensity per-mille (0..1000) for a pixel at radial distance `d` (0..2).
uint32_t levelFor(bool inhale, uint32_t phase, uint32_t d) {
    const uint32_t radial = (d * kPerMille) / 2u;  // 0, 500, 1000
    if (inhale) {
        // Centre (radial 0) starts lighting first; edge (radial 1000) starts
        // last and reaches full brightness at the end of the inhale.
        const uint32_t start = (radial * kLeadSpan) / kPerMille;
        if (phase <= start) {
            return 0;
        }
        return minU32(kPerMille, ((phase - start) * kPerMille) / kFadeSpan);
    }
    // Exhale: edge starts fading first (start 0), centre fades last
    // (start = kLeadSpan); every pixel is dark at the end of the exhale.
    const uint32_t start = ((kPerMille - radial) * kLeadSpan) / kPerMille;
    if (phase <= start) {
        return kPerMille;
    }
    const uint32_t delta = phase - start;
    if (delta >= kFadeSpan) {
        return 0;
    }
    return kPerMille - (delta * kPerMille) / kFadeSpan;
}

}  // namespace

size_t renderBreathing(uint32_t elapsedMs, const BreathingConfig& cfg,
                       Rgb* out, size_t outCap) {
    if (out == nullptr || outCap == 0) {
        return 0;
    }
    const size_t count = (kPixelCount < outCap) ? kPixelCount : outCap;

    const uint64_t period = static_cast<uint64_t>(cfg.inhaleMs) + cfg.exhaleMs;
    if (period == 0) {
        for (size_t i = 0; i < count; ++i) out[i] = Rgb{0, 0, 0};
        return count;
    }
    const uint32_t t = static_cast<uint32_t>(elapsedMs % period);
    const bool inhale = t < cfg.inhaleMs;
    uint32_t phase = 0;
    if (inhale) {
        phase = (cfg.inhaleMs > 0) ? ((t * kPerMille) / cfg.inhaleMs) : kPerMille;
    } else {
        phase = (cfg.exhaleMs > 0)
                    ? (((t - cfg.inhaleMs) * kPerMille) / cfg.exhaleMs)
                    : kPerMille;
    }
    phase = minU32(phase, kPerMille);

    for (size_t i = 0; i < count; ++i) {
        const uint32_t d = centreDistance(i);
        const uint32_t level = levelFor(inhale, phase, d);
        const uint8_t intensity =
            static_cast<uint8_t>((level * static_cast<uint32_t>(cfg.peakLevel)) /
                                 kPerMille);
        uint8_t r = 0;
        uint8_t g = 0;
        uint8_t b = 0;
        amberChannels(intensity, &r, &g, &b);
        out[i] = Rgb{r, g, b};
    }
    return count;
}

}  // namespace breathing
}  // namespace conflict_voice

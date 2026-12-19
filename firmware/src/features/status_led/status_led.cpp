#include "features/status_led/status_led.h"

namespace conflict_voice {
namespace {

Rgb make(uint8_t r, uint8_t g, uint8_t b) { return Rgb{r, g, b}; }

// Small, deterministic brightness ramp for pulses without floating point.
uint8_t pulse(uint32_t tick, uint8_t low, uint8_t high) {
    const uint32_t phase = tick % 16;
    const uint32_t tri = (phase < 8) ? phase : (15 - phase);
    return static_cast<uint8_t>(low + ((high - low) * tri) / 7);
}

}  // namespace

size_t renderPattern(LedState state, uint32_t tick, Rgb* out, size_t outCap) {
    if (out == nullptr || outCap == 0) {
        return 0;
    }
    const size_t count = (kPixelCount < outCap) ? kPixelCount : outCap;

    switch (state) {
        case LedState::Off:
            for (size_t i = 0; i < count; ++i) out[i] = make(0, 0, 0);
            break;

        case LedState::Listening: {
            // Gentle breathing cool-white; a few pixels sweep to show liveness.
            const uint8_t level = pulse(tick, 4, 24);
            const size_t sweep = tick % kPixelCount;
            for (size_t i = 0; i < count; ++i) {
                out[i] = (i == sweep) ? make(level, level, level)
                                      : make(level / 2, level / 2, level);
            }
            break;
        }

        case LedState::Conflict: {
            // Whole matrix pulses red for high salience.
            const uint8_t level = pulse(tick, 60, 255);
            for (size_t i = 0; i < count; ++i) out[i] = make(level, 0, 0);
            break;
        }

        case LedState::Cooldown: {
            // Amber, dimmer than conflict.
            const uint8_t level = pulse(tick, 8, 40);
            for (size_t i = 0; i < count; ++i) out[i] = make(level, level / 2, 0);
            break;
        }

        case LedState::Error: {
            // Alternating red/blue checkerboard, static — easy to spot a fault.
            for (size_t i = 0; i < count; ++i) {
                const size_t row = i / 5;
                const size_t col = i % 5;
                out[i] = ((row + col) % 2 == 0) ? make(80, 0, 0) : make(0, 0, 80);
            }
            break;
        }
    }
    return count;
}

Rgb averageColor(const Rgb* colors, size_t count) {
    if (colors == nullptr || count == 0) {
        return make(0, 0, 0);
    }
    uint32_t r = 0;
    uint32_t g = 0;
    uint32_t b = 0;
    for (size_t i = 0; i < count; ++i) {
        r += colors[i].r;
        g += colors[i].g;
        b += colors[i].b;
    }
    return make(static_cast<uint8_t>(r / count),
                static_cast<uint8_t>(g / count),
                static_cast<uint8_t>(b / count));
}

}  // namespace conflict_voice

#ifndef CONFLICT_VOICE_STATUS_LED_H
#define CONFLICT_VOICE_STATUS_LED_H

#include <stddef.h>
#include <stdint.h>

#include "core/rgb.h"

namespace conflict_voice {

// Pure logic: maps a runtime state to WS2812 colors for a 5x5 (25-pixel)
// matrix. No Arduino/NeoPixel dependency — host-testable. Order is GRB per
// the WS2812B datasheet; the caller passes raw 8-bit channel intensities.
// `Rgb` and `kPixelCount` live in core/rgb.h.
enum class LedState {
    Off,        // muted or disabled
    Listening,  // normal monitoring
    Conflict,   // conflict pattern detected
    Cooldown,   // post-conflict cooldown
    Error,      // hardware init failure
};

// Fill `out` (must have >= kPixelCount entries) with the pattern for `state`.
// `tick` animates pulses/sequences. Returns the number of pixels written.
size_t renderPattern(LedState state, uint32_t tick, Rgb* out, size_t outCap);

// Aggregate an array of colors into a single summary for self-test reporting.
Rgb averageColor(const Rgb* colors, size_t count);

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_STATUS_LED_H

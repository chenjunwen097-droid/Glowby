#ifndef CONFLICT_VOICE_CORE_RGB_H
#define CONFLICT_VOICE_CORE_RGB_H

#include <stddef.h>
#include <stdint.h>

namespace conflict_voice {

// Pure shared pixel type: 8-bit channel intensities in R/G/B order (the
// WS2812 panel adapter converts to the wire GRB order). No Arduino/NeoPixel
// dependency, so renderers and drivers can both include this header.
struct Rgb {
    uint8_t r;
    uint8_t g;
    uint8_t b;
};

// Geometry of the external 5x5 WS2812 matrix.
constexpr size_t kPixelCount = 25;  // 5x5 matrix

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_CORE_RGB_H

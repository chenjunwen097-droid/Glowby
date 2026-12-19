#ifndef CONFLICT_VOICE_WS2812_PANEL_H
#define CONFLICT_VOICE_WS2812_PANEL_H

#ifdef ARDUINO

#include <Adafruit_NeoPixel.h>

#include "core/rgb.h"

namespace conflict_voice {

// Thin HAL adapter: drives the external 5x5 WS2812 matrix on a single data
// pin. Supply is from an independent external power module; only DIN is
// connected to the MCU (plus a shared ground, see hardware-safety.md).
class Ws2812Panel {
public:
    explicit Ws2812Panel(int8_t dataPin);

    void begin();
    // Show a pattern from the pure-logic renderer. `colors` is GRB-agnostic
    // Rgb; this adapter converts to the library's GRB ordering.
    void show(const Rgb* colors, size_t count);
    void clear();

private:
    Adafruit_NeoPixel strip;
};

}  // namespace conflict_voice

#endif  // ARDUINO

#endif  // CONFLICT_VOICE_WS2812_PANEL_H

#ifdef ARDUINO

#include "drivers/ws2812_panel.h"

namespace conflict_voice {

Ws2812Panel::Ws2812Panel(int8_t dataPin)
    : strip(kPixelCount, dataPin, NEO_GRB + NEO_KHZ800) {}

void Ws2812Panel::begin() {
    strip.begin();
    strip.setBrightness(64);  // limit current: 25 px full white ~1.5 A; cap for self-test
    strip.clear();
    strip.show();
}

void Ws2812Panel::show(const Rgb* colors, size_t count) {
    if (colors == nullptr) {
        return;
    }
    const size_t n = (count < kPixelCount) ? count : kPixelCount;
    for (size_t i = 0; i < n; ++i) {
        strip.setPixelColor(i, strip.Color(colors[i].r, colors[i].g, colors[i].b));
    }
    strip.show();
}

void Ws2812Panel::clear() {
    strip.clear();
    strip.show();
}

}  // namespace conflict_voice

#endif  // ARDUINO

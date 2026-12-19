#ifndef CONFLICT_VOICE_CORE_PINS_H
#define CONFLICT_VOICE_CORE_PINS_H

#include <stdint.h>

namespace conflict_voice {
namespace pins {

// Single source of truth for every GPIO the node uses or reserves. Mirrors
// the canonical pin table in docs/agents/toolchain.md; change the doc first,
// then this header. Drivers and features must not repeat pin literals.

constexpr int8_t kLedData = 11;      // external WS2812 5x5 matrix DIN
constexpr int8_t kMute = 0;          // BOOT button to GND, active low
constexpr int8_t kI2sRxSck = 4;      // INMP441 BCLK
constexpr int8_t kI2sRxWs = 5;       // INMP441 LRCLK
constexpr int8_t kI2sRxSd = 6;       // INMP441 DATA
constexpr int8_t kI2sTxBclk = 15;    // MAX98357A BCLK - reserved, not wired in v1
constexpr int8_t kI2sTxLrc = 16;     // MAX98357A LRC  - reserved, not wired in v1
constexpr int8_t kI2sTxDin = 7;      // MAX98357A DIN  - reserved, not wired in v1
constexpr int8_t kTouch = 10;        // S3 touch channel - reserved, unused by breathing slice
constexpr int8_t kGpio14Floating = 14;  // touch-channel conflict: must stay floating

// Compile-time collision guards: keep radio/status/USB pins free (see
// toolchain.md for the board-level pins already consumed by the schematic).
static_assert(kLedData != kMute, "LED data pin must differ from mute pin");
static_assert(kLedData != kTouch, "LED data pin must differ from touch pin");
static_assert(kLedData != kGpio14Floating, "LED data pin must not use reserved GPIO14");
static_assert(kMute != kTouch, "mute pin must differ from touch pin");
static_assert(kMute != kGpio14Floating, "mute pin must not use reserved GPIO14");
static_assert(kTouch != kGpio14Floating, "touch pin must differ from reserved GPIO14");

static_assert(kI2sRxSck != kI2sRxWs, "I2S clock pins must be distinct");
static_assert(kI2sRxSck != kI2sRxSd, "I2S clock and data pins must be distinct");
static_assert(kI2sRxWs != kI2sRxSd, "I2S word-select and data pins must be distinct");
static_assert(kI2sRxSck != kLedData && kI2sRxWs != kLedData && kI2sRxSd != kLedData,
              "I2S RX pins must not collide with the status LED pin");
static_assert(kI2sRxSck != kMute && kI2sRxWs != kMute && kI2sRxSd != kMute,
              "I2S RX pins must not collide with the mute pin");
static_assert(kI2sRxSck != kTouch && kI2sRxWs != kTouch && kI2sRxSd != kTouch,
              "I2S RX pins must not collide with the touch pin");
static_assert(kI2sRxSck != kGpio14Floating && kI2sRxWs != kGpio14Floating &&
                  kI2sRxSd != kGpio14Floating,
              "I2S RX pins must not use the reserved pin");

static_assert(kI2sTxBclk != kI2sTxLrc && kI2sTxBclk != kI2sTxDin &&
                  kI2sTxLrc != kI2sTxDin,
              "I2S TX reserved pins must be distinct");

// Every pin assigned to a function must be distinct from every other one.
static_assert(kI2sTxBclk != kLedData && kI2sTxLrc != kLedData && kI2sTxDin != kLedData,
              "I2S TX pins must not collide with the status LED pin");
static_assert(kI2sTxBclk != kMute && kI2sTxLrc != kMute && kI2sTxDin != kMute,
              "I2S TX pins must not collide with the mute pin");
static_assert(kI2sTxBclk != kTouch && kI2sTxLrc != kTouch && kI2sTxDin != kTouch,
              "I2S TX pins must not collide with the touch pin");
static_assert(kI2sTxBclk != kGpio14Floating && kI2sTxLrc != kGpio14Floating &&
                  kI2sTxDin != kGpio14Floating,
              "I2S TX pins must not use the reserved pin");
static_assert(kI2sTxBclk != kI2sRxSck && kI2sTxBclk != kI2sRxWs &&
                  kI2sTxBclk != kI2sRxSd && kI2sTxLrc != kI2sRxSck &&
                  kI2sTxLrc != kI2sRxWs && kI2sTxLrc != kI2sRxSd &&
                  kI2sTxDin != kI2sRxSck && kI2sTxDin != kI2sRxWs &&
                  kI2sTxDin != kI2sRxSd,
              "I2S TX pins must not collide with I2S RX pins");

}  // namespace pins
}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_CORE_PINS_H

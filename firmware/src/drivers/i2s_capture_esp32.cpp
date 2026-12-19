#ifdef ARDUINO

#include "drivers/i2s_capture.h"
#include "core/pins.h"

namespace conflict_voice {
namespace {

constexpr int kPinSck = pins::kI2sRxSck;
constexpr int kPinWs = pins::kI2sRxWs;
constexpr int kPinSd = pins::kI2sRxSd;

// The collision guards for the I2S pins against LED / touch / reserved GPIO14
// live in core/pins.h (the single pin source of truth).

// Baseline-to-be-calibrated capture settings.
constexpr uint32_t kSampleRateHz = 16000;
constexpr size_t kMaxWordsPerRead = 512;

}  // namespace

bool EspI2sFrameSource::begin() {
    // ESP_I2S setPins(bclk, ws, dout, din, mclk): SD is RX data, so it must be
    // passed as din (4th arg). Passing it 3rd selects TX-only and leaves
    // rx_chan NULL while begin() still returns true.
    i2s.setPins(kPinSck, kPinWs, -1, kPinSd);
    return i2s.begin(I2S_MODE_STD, kSampleRateHz, I2S_DATA_BIT_WIDTH_32BIT,
                     I2S_SLOT_MODE_STEREO);
}

size_t EspI2sFrameSource::read(int32_t* buffer, size_t capacity) {
    if (buffer == nullptr || capacity == 0) {
        return 0;
    }
    const size_t words = (capacity < kMaxWordsPerRead) ? capacity : kMaxWordsPerRead;
    const size_t bytes = i2s.readBytes(reinterpret_cast<char*>(buffer),
                                       words * sizeof(int32_t));
    return bytes / sizeof(int32_t);
}

}  // namespace conflict_voice

#endif  // ARDUINO

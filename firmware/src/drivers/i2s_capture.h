#ifndef CONFLICT_VOICE_I2S_CAPTURE_H
#define CONFLICT_VOICE_I2S_CAPTURE_H

#include <stddef.h>
#include <stdint.h>

#ifdef ARDUINO
#include <ESP_I2S.h>
#endif

namespace conflict_voice {

class FrameSource {
public:
    virtual ~FrameSource() = default;
    // Fill up to `capacity` 32-bit words (interleaved stereo). Return words written.
    virtual size_t read(int32_t* buffer, size_t capacity) = 0;
};

#ifdef ARDUINO
// Concrete frame source backed by the on-chip I2S peripheral.
class EspI2sFrameSource : public FrameSource {
public:
    bool begin();
    size_t read(int32_t* buffer, size_t capacity) override;

private:
    I2SClass i2s;
};
#endif

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_I2S_CAPTURE_H

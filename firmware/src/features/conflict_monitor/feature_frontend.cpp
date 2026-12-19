#include "features/conflict_monitor/feature_frontend.h"

#include <math.h>

namespace conflict_voice {
namespace {

float windowRmsDb(const int16_t* samples, size_t count) {
    if (samples == nullptr || count == 0) {
        return kSilenceDb;
    }
    double sumSquares = 0.0;
    for (size_t i = 0; i < count; ++i) {
        const double v = static_cast<double>(samples[i]);
        sumSquares += v * v;
    }
    const double rms = sqrt(sumSquares / static_cast<double>(count));
    if (rms < 1e-9) {
        return kSilenceDb;
    }
    const double db = 20.0 * log10(rms / 32768.0);
    return static_cast<float>(db < kSilenceDb ? kSilenceDb : db);
}

}  // namespace

AcousticFrontend::AcousticFrontend(const FrontendConfig& cfg) : cfg_(cfg) {
    uint32_t rate = (cfg_.sampleRateHz == 0) ? 16000 : cfg_.sampleRateHz;
    uint32_t ms = (cfg_.windowMs == 0) ? 50 : cfg_.windowMs;
    size_t samples = static_cast<size_t>((rate / 1000u) * ms);
    if (samples == 0) {
        samples = 1;
    }
    if (samples > kMaxWindowSamples) {
        samples = kMaxWindowSamples;
        ms = static_cast<uint32_t>((samples * 1000u) / rate);
        if (ms == 0) {
            ms = 1;
        }
    }
    windowMs_ = ms;
    windowSamples_ = samples;
}

void AcousticFrontend::reset() {
    filled_ = 0;
    windowsEmitted_ = 0;
    speechActive_ = false;
    seenSpeech_ = false;
    silenceMs_ = 0;
    for (size_t i = 0; i < kMaxWindowSamples; ++i) {
        frame_[i] = 0;
    }
}

void AcousticFrontend::emitWindow(FeatureWindow* out) {
    const float rmsDb = windowRmsDb(frame_, windowSamples_);
    const bool speech = rmsDb >= cfg_.speechGateDbfs;

    bool turnStart = false;
    int32_t gapMs = 0;

    if (speech) {
        if (!speechActive_) {
            if (seenSpeech_) {
                turnStart = true;
                gapMs = silenceMs_;
            }
            seenSpeech_ = true;
            silenceMs_ = 0;
        }
        speechActive_ = true;
    } else {
        if (speechActive_) {
            speechActive_ = false;
            silenceMs_ = 0;
        }
        if (seenSpeech_) {
            silenceMs_ += static_cast<int32_t>(windowMs_);
        }
    }

    if (out != nullptr) {
        out->startMs = windowsEmitted_ * static_cast<uint64_t>(windowMs_);
        out->durationMs = windowMs_;
        out->rmsDb = rmsDb;
        out->pitchHz = 0.0f;
        out->speech = speech;
        out->turnStart = turnStart;
        out->gapMs = gapMs;
    }
    ++windowsEmitted_;
}

size_t AcousticFrontend::feed(const int16_t* samples, size_t count,
                              FeatureWindow* out, size_t outCap) {
    if (samples == nullptr || count == 0 || out == nullptr || outCap == 0) {
        return 0;
    }
    size_t produced = 0;
    size_t i = 0;
    while (i < count) {
        const size_t need = windowSamples_ - filled_;
        const size_t take = (count - i < need) ? (count - i) : need;
        for (size_t k = 0; k < take; ++k) {
            frame_[filled_ + k] = samples[i + k];
        }
        filled_ += take;
        i += take;
        if (filled_ == windowSamples_) {
            if (produced < outCap) {
                emitWindow(&out[produced]);
                ++produced;
            } else {
                // Still advance the stream state but drop the output window.
                emitWindow(nullptr);
            }
            filled_ = 0;
        }
    }
    return produced;
}

}  // namespace conflict_voice

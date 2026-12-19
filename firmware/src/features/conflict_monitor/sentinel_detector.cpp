#include "features/conflict_monitor/sentinel_detector.h"

#include <math.h>

namespace conflict_voice {
namespace {

constexpr double kPi = 3.14159265358979323846;

double dbToPower(double db) { return pow(10.0, db / 10.0); }

double powerToDb(double power) {
    if (power <= 0.0) {
        return static_cast<double>(kSilenceDb);
    }
    return 10.0 * log10(power);
}

double clamp01(double v) {
    if (v < 0.0) {
        return 0.0;
    }
    if (v > 1.0) {
        return 1.0;
    }
    return v;
}

// Lower percentile (0..100) from an ascending sorted array. P10 approximates
// the noise floor; P50 is the rolling median.
double sortedPercentile(const float* sorted, size_t count, float pct) {
    if (count == 0 || sorted == nullptr) {
        return static_cast<double>(kSilenceDb);
    }
    if (pct <= 0.0f) {
        return static_cast<double>(sorted[0]);
    }
    if (pct >= 100.0f) {
        return static_cast<double>(sorted[count - 1]);
    }
    size_t idx = static_cast<size_t>((static_cast<double>(pct) *
                                      static_cast<double>(count)) /
                                     100.0);
    if (idx >= count) {
        idx = count - 1;
    }
    return static_cast<double>(sorted[idx]);
}

}  // namespace

SentinelDetector::SentinelDetector(const SentinelConfig& cfg) : cfg_(cfg) {
    // Guard values that would break indexing or divide by zero.
    if (cfg_.baselineWindowS == 0) cfg_.baselineWindowS = 1;
    if (cfg_.rmsMinMs == 0) cfg_.rmsMinMs = 1;
    if (cfg_.alertMinMs == 0) cfg_.alertMinMs = 1;
    if (cfg_.noiseFloorPct < 0.0f) cfg_.noiseFloorPct = 0.0f;
    if (cfg_.noiseFloorPct > 100.0f) cfg_.noiseFloorPct = 100.0f;
    if (cfg_.rmsRiseDb < 0.0f) cfg_.rmsRiseDb = 0.0f;
    if (cfg_.noiseFloorRiseDb < 0.0f) cfg_.noiseFloorRiseDb = 0.0f;

    SpeechGateConfig& g = cfg_.speechGate;
    if (g.windowMs == 0) g.windowMs = 1;
    if (g.speechDutyMin < 0.0f) g.speechDutyMin = 0.0f;
    if (g.speechDutyMin > 1.0f) g.speechDutyMin = 1.0f;
    if (g.modBandLowHz < 0.0f) g.modBandLowHz = 0.0f;
    if (g.modBandHighHz < g.modBandLowHz) g.modBandHighHz = g.modBandLowHz;
    if (g.modRatioMin < 0.0f) g.modRatioMin = 0.0f;  // > 1 is allowed: disables branch
    if (g.modMinVarianceDb2 < 0.0f) g.modMinVarianceDb2 = 0.0f;
    if (g.syllablePeakPromDb < 0.0f) g.syllablePeakPromDb = 0.0f;
    if (g.syllableMinSepMs == 0) g.syllableMinSepMs = 1;
}

void SentinelDetector::reset() {
    // Reset fields explicitly instead of `*this = SentinelDetector(cfg_)`:
    // that temporary would be large on the stack and can overflow the ESP32
    // Arduino loopTask stack (8 KB). Ring contents are irrelevant once counts
    // are zeroed.
    baselineHead_ = 0;
    baselineCount_ = 0;
    loudHead_ = 0;
    loudCount_ = 0;
    gateHead_ = 0;
    gateCount_ = 0;
    initialized_ = false;
    streamStartMs_ = 0;
    lastEndMs_ = 0;
    baselineDb_ = kSilenceDb;
    loudnessDb_ = kSilenceDb;
    noiseFloorDb_ = kSilenceDb;
    noiseFloorRefDb_ = kSilenceDb;
    floorRefSet_ = false;
    rmsRiseActive_ = false;
    floorGateActive_ = false;
    speechDuty_ = 0.0;
    modRatio_ = 0.0;
    syllablePeaks_ = 0;
    speechGateActive_ = false;
    evidence_ = false;
    cooldownEndMs_ = 0;
    alertActive_ = false;
    alertStartMs_ = 0;
    sequence_ = 0;
    recording_ = false;
}

void SentinelDetector::setRecordingInProgress(bool active) {
    recording_ = active;
    if (active) {
        alertActive_ = false;
    }
}

// --- baseline ------------------------------------------------------------

void SentinelDetector::baselineEvict(uint64_t now) {
    const uint64_t windowMs =
        static_cast<uint64_t>(cfg_.baselineWindowS) * 1000ULL;
    while (baselineCount_ > 0) {
        const TimedDb& oldest = baselineRing_[baselineHead_];
        if (oldest.endMs + windowMs > now) {
            break;
        }
        const float v = oldest.db;
        size_t pos = 0;
        while (pos < baselineCount_ && baselineSorted_[pos] != v) {
            ++pos;
        }
        if (pos < baselineCount_) {
            for (size_t i = pos + 1; i < baselineCount_; ++i) {
                baselineSorted_[i - 1] = baselineSorted_[i];
            }
        }
        baselineHead_ = (baselineHead_ + 1) % kDetectorBaselineCap;
        --baselineCount_;
    }
}

void SentinelDetector::baselinePush(uint64_t endMs, float db) {
    if (baselineCount_ >= kDetectorBaselineCap) {
        baselineEvict(baselineRing_[baselineHead_].endMs + 1);
        if (baselineCount_ >= kDetectorBaselineCap) {
            return;
        }
    }
    const size_t idx = (baselineHead_ + baselineCount_) % kDetectorBaselineCap;
    baselineRing_[idx].endMs = endMs;
    baselineRing_[idx].db = db;
    ++baselineCount_;

    size_t insertPos = 0;
    while (insertPos + 1 < baselineCount_ && baselineSorted_[insertPos] <= db) {
        ++insertPos;
    }
    for (size_t i = baselineCount_ - 1; i > insertPos; --i) {
        baselineSorted_[i] = baselineSorted_[i - 1];
    }
    baselineSorted_[insertPos] = db;
}

double SentinelDetector::baselinePercentile(float pct) const {
    return sortedPercentile(baselineSorted_, baselineCount_, pct);
}

// --- loudness ring -------------------------------------------------------

void SentinelDetector::loudEvict(uint64_t now) {
    const uint64_t windowMs = static_cast<uint64_t>(cfg_.rmsMinMs);
    while (loudCount_ > 0) {
        const TimedPower& oldest = loudRing_[loudHead_];
        if (oldest.endMs + windowMs > now) {
            break;
        }
        loudHead_ = (loudHead_ + 1) % kDetectorLoudnessCap;
        --loudCount_;
    }
}

void SentinelDetector::loudPush(uint64_t endMs, double power) {
    if (loudCount_ >= kDetectorLoudnessCap) {
        loudHead_ = (loudHead_ + 1) % kDetectorLoudnessCap;
        --loudCount_;
    }
    const size_t idx = (loudHead_ + loudCount_) % kDetectorLoudnessCap;
    loudRing_[idx].endMs = endMs;
    loudRing_[idx].power = power;
    ++loudCount_;
}

double SentinelDetector::loudMeanPower() const {
    if (loudCount_ == 0) {
        return 0.0;
    }
    double sum = 0.0;
    for (size_t i = 0; i < loudCount_; ++i) {
        const size_t idx = (loudHead_ + i) % kDetectorLoudnessCap;
        sum += loudRing_[idx].power;
    }
    return sum / static_cast<double>(loudCount_);
}

// --- speech-likeness gate ring -------------------------------------------

void SentinelDetector::gateEvict(uint64_t now) {
    const uint64_t windowMs =
        static_cast<uint64_t>(cfg_.speechGate.windowMs);
    while (gateCount_ > 0) {
        if (gateEndMs_[gateHead_] + windowMs > now) {
            break;
        }
        gateHead_ = (gateHead_ + 1) % kSentinelGateCap;
        --gateCount_;
    }
}

void SentinelDetector::gatePush(uint64_t endMs, float db, bool speech) {
    if (gateCount_ >= kSentinelGateCap) {
        gateHead_ = (gateHead_ + 1) % kSentinelGateCap;
        --gateCount_;
    }
    const size_t idx = (gateHead_ + gateCount_) % kSentinelGateCap;
    gateEndMs_[idx] = endMs;
    gateDb_[idx] = db;
    gateSpeech_[idx] = speech;
    ++gateCount_;
}

double SentinelDetector::modulationRatio(uint32_t windowMs) const {
    const size_t n = gateCount_;
    if (n < 4 || windowMs == 0) {
        return 0.0;
    }
    double mean = 0.0;
    for (size_t i = 0; i < n; ++i) {
        mean += static_cast<double>(
            gateDb_[(gateHead_ + i) % kSentinelGateCap]);
    }
    mean /= static_cast<double>(n);

    double variance = 0.0;
    for (size_t i = 0; i < n; ++i) {
        const double d = static_cast<double>(
                             gateDb_[(gateHead_ + i) % kSentinelGateCap]) -
                         mean;
        variance += d * d;
    }
    variance /= static_cast<double>(n);
    if (variance < static_cast<double>(cfg_.speechGate.modMinVarianceDb2)) {
        return 0.0;
    }

    const double fs = 1000.0 / static_cast<double>(windowMs);
    int kLow = static_cast<int>(ceil(static_cast<double>(
                   cfg_.speechGate.modBandLowHz) * static_cast<double>(n) /
                   fs));
    int kHigh = static_cast<int>(floor(static_cast<double>(
                    cfg_.speechGate.modBandHighHz) * static_cast<double>(n) /
                    fs));
    if (kLow < 1) {
        kLow = 1;
    }
    const int kMax = static_cast<int>(n / 2);
    if (kHigh > kMax) {
        kHigh = kMax;
    }
    if (kHigh < kLow) {
        return 0.0;
    }

    double bandPower = 0.0;
    const double step = 2.0 * kPi / static_cast<double>(n);
    for (int k = kLow; k <= kHigh; ++k) {
        double re = 0.0;
        double im = 0.0;
        for (size_t i = 0; i < n; ++i) {
            const double d =
                static_cast<double>(
                    gateDb_[(gateHead_ + i) % kSentinelGateCap]) -
                mean;
            const double ang = step * static_cast<double>(k) *
                               static_cast<double>(i);
            re += d * cos(ang);
            im -= d * sin(ang);
        }
        bandPower += 2.0 * (re * re + im * im) /
                     (static_cast<double>(n) * static_cast<double>(n));
    }
    return clamp01(bandPower / variance);
}

uint32_t SentinelDetector::countSyllablePeaks(uint32_t windowMs) const {
    if (gateCount_ < 3 || windowMs == 0) {
        return 0;
    }
    size_t sep = static_cast<size_t>(
        (cfg_.speechGate.syllableMinSepMs + windowMs - 1) / windowMs);
    if (sep < 1) {
        sep = 1;
    }
    const float prom = cfg_.speechGate.syllablePeakPromDb;
    const float floorDb = cfg_.speechGate.syllableFloorDb;

    uint32_t peaks = 0;
    int lastPeak = -1000000;
    for (size_t i = 1; i + 1 < gateCount_; ++i) {
        const float a =
            gateDb_[(gateHead_ + i - 1) % kSentinelGateCap];
        const float b = gateDb_[(gateHead_ + i) % kSentinelGateCap];
        const float c =
            gateDb_[(gateHead_ + i + 1) % kSentinelGateCap];
        if (b < floorDb) {
            continue;
        }
        // Local maximum over the two adjacent 50 ms samples. At 20 Hz a 4-6 Hz
        // syllable peak often falls between samples, so prominence is measured
        // against the LOWER neighbour (the valley side) rather than requiring
        // both sides to clear the same margin.
        if (!(b > a && b >= c)) {
            continue;
        }
        const float lower = (a < c) ? a : c;
        if (b - lower < prom) {
            continue;
        }
        if (static_cast<int>(i) - lastPeak < static_cast<int>(sep)) {
            continue;
        }
        ++peaks;
        lastPeak = static_cast<int>(i);
    }
    return peaks;
}

void SentinelDetector::evaluateSpeechGate(uint64_t now, uint32_t windowMs) {
    const uint64_t gateWindowMs =
        static_cast<uint64_t>(cfg_.speechGate.windowMs);
    const bool ready = (now - streamStartMs_) >= gateWindowMs;

    if (gateCount_ == 0) {
        speechDuty_ = 0.0;
        modRatio_ = 0.0;
        syllablePeaks_ = 0;
        speechGateActive_ = !cfg_.speechGate.enable;
        return;
    }

    size_t speechCount = 0;
    for (size_t i = 0; i < gateCount_; ++i) {
        if (gateSpeech_[(gateHead_ + i) % kSentinelGateCap]) {
            ++speechCount;
        }
    }
    speechDuty_ = static_cast<double>(speechCount) /
                  static_cast<double>(gateCount_);
    modRatio_ = ready ? modulationRatio(windowMs) : 0.0;
    syllablePeaks_ = ready ? countSyllablePeaks(windowMs) : 0;

    if (!cfg_.speechGate.enable) {
        speechGateActive_ = true;  // gate disabled: behave like v1.0 sentinel
        return;
    }
    const bool dutyOk =
        speechDuty_ >= static_cast<double>(cfg_.speechGate.speechDutyMin);
    const bool peaksOk = syllablePeaks_ >= cfg_.speechGate.syllableMinCount;
    const bool modOk =
        (modRatio_ >= static_cast<double>(cfg_.speechGate.modRatioMin)) &&
        (syllablePeaks_ >= cfg_.speechGate.modMinPeaks);
    speechGateActive_ = ready && dutyOk && (modOk || peaksOk);
}

// --- main step -----------------------------------------------------------

bool SentinelDetector::process(const FeatureWindow& w, ConflictEvent* out) {
    if (out != nullptr) {
        *out = ConflictEvent{};
    }
    if (w.durationMs == 0) {
        return false;
    }
    const uint64_t start = w.startMs;
    const uint64_t now = start + static_cast<uint64_t>(w.durationMs);
    if (initialized_ && start < lastEndMs_) {
        return false;  // overlapping, duplicate or backwards input rejected
    }
    if (!initialized_) {
        initialized_ = true;
        streamStartMs_ = start;
    }
    lastEndMs_ = now;

    // Rolling baseline over the configured window: median for loudness rise,
    // low percentile for the noise-floor estimate.
    baselineEvict(now);
    baselinePush(now, w.rmsDb);
    baselineDb_ = baselinePercentile(50.0f);
    noiseFloorDb_ = baselinePercentile(cfg_.noiseFloorPct);

    // Long-term lower-envelope reference floor: follows quiet floors down,
    // does not chase a rising floor upward.
    if (!floorRefSet_ || noiseFloorDb_ < noiseFloorRefDb_) {
        noiseFloorRefDb_ = noiseFloorDb_;
        floorRefSet_ = true;
    }

    // Sustained loudness mean (1 s mean power, initial).
    loudEvict(now);
    loudPush(now, dbToPower(static_cast<double>(w.rmsDb)));
    loudnessDb_ = powerToDb(loudMeanPower());

    // Speech-likeness gate ring over the trailing gate window.
    gateEvict(now);
    gatePush(now, w.rmsDb, w.speech);
    evaluateSpeechGate(now, w.durationMs);

    // Sentinel evidence: loudness rise + noise-floor gate + speech gate.
    const double riseDb = loudnessDb_ - baselineDb_;
    rmsRiseActive_ =
        (now - streamStartMs_ >= static_cast<uint64_t>(cfg_.rmsMinMs)) &&
        (riseDb >= static_cast<double>(cfg_.rmsRiseDb));

    const double floorExcess = noiseFloorDb_ - noiseFloorRefDb_;
    floorGateActive_ =
        (cfg_.noiseFloorRiseDb > 0.0f) &&
        (floorExcess >= static_cast<double>(cfg_.noiseFloorRiseDb));

    evidence_ = rmsRiseActive_ && !floorGateActive_ && speechGateActive_;

    const bool inCooldown = (start < cooldownEndMs_);
    bool emitted = false;

    if (recording_) {
        alertActive_ = false;
    } else if (inCooldown) {
        // Do not accumulate during cooldown: a fresh sustained window is needed.
        alertActive_ = false;
    } else if (evidence_) {
        if (!alertActive_) {
            alertActive_ = true;
            alertStartMs_ = start;
        }
        const uint64_t sustained = now - alertStartMs_;
        if (sustained >= static_cast<uint64_t>(cfg_.alertMinMs)) {
            ++sequence_;
            if (out != nullptr) {
                out->startMs = alertStartMs_;
                out->timestampMs = now;
                out->durationMs = static_cast<uint32_t>(sustained);
                out->sequence = sequence_;
                // Confidence is the pure loudness-rise margin (0.5..1): a
                // ranking/telemetry score, not a probability. No corroboration
                // score enters the trigger decision.
                const double riseMargin =
                    (cfg_.rmsRiseDb > 0.0f)
                        ? clamp01((riseDb - static_cast<double>(cfg_.rmsRiseDb)) /
                                  static_cast<double>(cfg_.rmsRiseDb))
                        : 1.0;
                out->confidence =
                    static_cast<float>(clamp01(0.5 + 0.5 * riseMargin));
            }
            cooldownEndMs_ = now + static_cast<uint64_t>(cfg_.cooldownMs);
            alertActive_ = false;
            emitted = true;
        }
    } else {
        alertActive_ = false;
    }

    return emitted;
}

SentinelStatus SentinelDetector::status() const {
    SentinelStatus s;
    s.baselineDb = static_cast<float>(baselineDb_);
    s.loudnessDb = static_cast<float>(loudnessDb_);
    s.noiseFloorDb = static_cast<float>(noiseFloorDb_);
    s.noiseFloorRefDb = static_cast<float>(noiseFloorRefDb_);
    s.rmsRise = rmsRiseActive_;
    s.noiseFloorGate = floorGateActive_;
    s.alertActive = alertActive_;
    s.cooldown = initialized_ && (lastEndMs_ < cooldownEndMs_);
    s.recordingSuppressed = recording_;
    s.speechDuty = static_cast<float>(speechDuty_);
    s.modRatio = static_cast<float>(modRatio_);
    s.syllablePeaks = syllablePeaks_;
    s.speechGate = speechGateActive_;
    s.evidence = evidence_;
    return s;
}

}  // namespace conflict_voice

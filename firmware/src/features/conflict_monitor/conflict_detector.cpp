#include "features/conflict_monitor/conflict_detector.h"

#include <math.h>

namespace conflict_voice {
namespace {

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

ConflictDetector::ConflictDetector(const DetectorConfig& cfg) : cfg_(cfg) {
    // Guard values that would break indexing or divide by zero.
    if (cfg_.baselineWindowS == 0) cfg_.baselineWindowS = 1;
    if (cfg_.rmsMinMs == 0) cfg_.rmsMinMs = 1;
    if (cfg_.alertMinMs == 0) cfg_.alertMinMs = 1;
    if (cfg_.noiseFloorPct < 0.0f) cfg_.noiseFloorPct = 0.0f;
    if (cfg_.noiseFloorPct > 100.0f) cfg_.noiseFloorPct = 100.0f;
    if (cfg_.rmsRiseDb < 0.0f) cfg_.rmsRiseDb = 0.0f;
    if (cfg_.noiseFloorRiseDb < 0.0f) cfg_.noiseFloorRiseDb = 0.0f;
}

void ConflictDetector::reset() {
    // Reset fields explicitly instead of `*this = ConflictDetector(cfg_)`:
    // that temporary would be large on the stack and can overflow the ESP32
    // Arduino loopTask stack (8 KB). Ring contents are irrelevant once counts
    // are zeroed.
    baselineHead_ = 0;
    baselineCount_ = 0;
    loudHead_ = 0;
    loudCount_ = 0;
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
    cooldownEndMs_ = 0;
    alertActive_ = false;
    alertStartMs_ = 0;
    sequence_ = 0;
    recording_ = false;
}

void ConflictDetector::setRecordingInProgress(bool active) {
    recording_ = active;
    if (active) {
        alertActive_ = false;
    }
}

// --- baseline ------------------------------------------------------------

void ConflictDetector::baselineEvict(uint64_t now) {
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

void ConflictDetector::baselinePush(uint64_t endMs, float db) {
    if (baselineCount_ >= kDetectorBaselineCap) {
        // Capacity overflow safety (only reachable with sub-50 ms windows).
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

double ConflictDetector::baselinePercentile(float pct) const {
    return sortedPercentile(baselineSorted_, baselineCount_, pct);
}

// --- loudness ring -------------------------------------------------------

void ConflictDetector::loudEvict(uint64_t now) {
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

void ConflictDetector::loudPush(uint64_t endMs, double power) {
    if (loudCount_ >= kDetectorLoudnessCap) {
        loudHead_ = (loudHead_ + 1) % kDetectorLoudnessCap;
        --loudCount_;
    }
    const size_t idx = (loudHead_ + loudCount_) % kDetectorLoudnessCap;
    loudRing_[idx].endMs = endMs;
    loudRing_[idx].power = power;
    ++loudCount_;
}

double ConflictDetector::loudMeanPower() const {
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

// --- main step -----------------------------------------------------------

bool ConflictDetector::process(const FeatureWindow& w, ConflictEvent* out) {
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

    // Sentinel evidence: loudness rise + noise-floor gate.
    const double riseDb = loudnessDb_ - baselineDb_;
    rmsRiseActive_ =
        (now - streamStartMs_ >= static_cast<uint64_t>(cfg_.rmsMinMs)) &&
        (riseDb >= static_cast<double>(cfg_.rmsRiseDb));

    const double floorExcess = noiseFloorDb_ - noiseFloorRefDb_;
    floorGateActive_ =
        (cfg_.noiseFloorRiseDb > 0.0f) &&
        (floorExcess >= static_cast<double>(cfg_.noiseFloorRiseDb));

    const bool evidence = rmsRiseActive_ && !floorGateActive_;
    const bool inCooldown = (start < cooldownEndMs_);
    bool emitted = false;

    if (recording_) {
        alertActive_ = false;
    } else if (inCooldown) {
        // Do not accumulate during cooldown: a fresh sustained window is needed.
        alertActive_ = false;
    } else if (evidence) {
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
                const double riseMargin =
                    (cfg_.rmsRiseDb > 0.0f)
                        ? clamp01((riseDb - static_cast<double>(cfg_.rmsRiseDb)) /
                                  static_cast<double>(cfg_.rmsRiseDb))
                        : 1.0;
                double floorMargin = 1.0;
                if (cfg_.noiseFloorRiseDb > 0.0f) {
                    floorMargin = clamp01(
                        (static_cast<double>(cfg_.noiseFloorRiseDb) - floorExcess) /
                        static_cast<double>(cfg_.noiseFloorRiseDb));
                }
                const double avg = (riseMargin + floorMargin) / 2.0;
                out->confidence = static_cast<float>(clamp01(0.5 + 0.5 * avg));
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

DetectorStatus ConflictDetector::status() const {
    DetectorStatus s;
    s.baselineDb = static_cast<float>(baselineDb_);
    s.loudnessDb = static_cast<float>(loudnessDb_);
    s.noiseFloorDb = static_cast<float>(noiseFloorDb_);
    s.noiseFloorRefDb = static_cast<float>(noiseFloorRefDb_);
    s.rmsRise = rmsRiseActive_;
    s.noiseFloorGate = floorGateActive_;
    s.alertActive = alertActive_;
    s.cooldown = initialized_ && (lastEndMs_ < cooldownEndMs_);
    s.recordingSuppressed = recording_;
    return s;
}

}  // namespace conflict_voice

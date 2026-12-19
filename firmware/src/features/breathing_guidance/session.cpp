#include "features/breathing_guidance/session.h"

namespace conflict_voice {
namespace breathing {

Session::Session(const BreathingConfig& cfg) : cfg_(cfg) {}

bool Session::start(uint32_t nowMs) {
    if (active_ || muted_) {
        return false;
    }
    active_ = true;
    startedMs_ = nowMs;
    return true;
}

bool Session::stop() {
    if (!active_) {
        return false;
    }
    active_ = false;
    return true;
}

bool Session::onConflict() {
    return stop();
}

bool Session::onMuteEnter() {
    muted_ = true;
    return stop();
}

void Session::onMuteRelease() {
    muted_ = false;  // never auto-resumes: active_ stays false
}

bool Session::poll(uint32_t nowMs) {
    if (!active_) {
        return false;
    }
    if (nowMs < startedMs_) {
        return false;  // clock went backwards; treat elapsed as 0
    }
    if (nowMs - startedMs_ >= cfg_.capMs) {
        active_ = false;
        return true;
    }
    return false;
}

uint32_t Session::elapsedMs(uint32_t nowMs) const {
    if (!active_ || nowMs < startedMs_) {
        return 0;
    }
    return nowMs - startedMs_;
}

}  // namespace breathing
}  // namespace conflict_voice

#ifndef CONFLICT_VOICE_BREATHING_SESSION_H
#define CONFLICT_VOICE_BREATHING_SESSION_H

#include <stdint.h>

#include "features/breathing_guidance/config.h"

namespace conflict_voice {
namespace breathing {

// Pure breathing-guidance session state machine (no Arduino, no globals, all
// time injected). Semantics:
//   - start(now): enters only if inactive and not muted; while active it is a
//     no-op and never resets the cap; startedMs is recorded at entry.
//   - stop(): leaves if active.
//   - onConflict(): clears an active session (returns true if it was active).
//   - onMuteEnter(): clears an active session and blocks start until release;
//     requests while muted are rejected and not cached (no auto-resume).
//   - onMuteRelease(): unmutes only; the session stays inactive.
//   - poll(now): expires the session once now - startedMs >= capMs; no event
//     renews the cap.
// Every mutator returns true only when `active` changed.
class Session {
public:
    explicit Session(const BreathingConfig& cfg = BreathingConfig());

    bool start(uint32_t nowMs);
    bool stop();
    bool onConflict();
    bool onMuteEnter();
    void onMuteRelease();
    bool poll(uint32_t nowMs);

    bool active() const { return active_; }
    bool muted() const { return muted_; }
    // Milliseconds since entry while active (0 when inactive or time went back).
    uint32_t elapsedMs(uint32_t nowMs) const;
    const BreathingConfig& config() const { return cfg_; }

private:
    BreathingConfig cfg_;
    bool active_ = false;
    bool muted_ = false;
    uint32_t startedMs_ = 0;
};

}  // namespace breathing
}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_BREATHING_SESSION_H

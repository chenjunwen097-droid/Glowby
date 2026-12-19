#ifndef CONFLICT_VOICE_BREATHING_POLICY_H
#define CONFLICT_VOICE_BREATHING_POLICY_H

namespace conflict_voice {
namespace breathing {

// What the panel should show right now. The policy only selects; the
// composition root dispatches to the matching renderer.
enum class Visual {
    Error,      // hardware init failure
    Off,        // muted
    Conflict,   // existing 2 s conflict alert hold
    Breathing,  // breathing guidance active and not masked
    Cooldown,   // post-conflict cooldown
    Listening,  // normal monitoring
};

struct PolicyInput {
    bool i2sReady = false;
    bool muted = false;
    bool conflictHold = false;
    bool breathing = false;
    bool cooldown = false;
};

// Priority: Error > Off (not ready or muted) > Conflict > Breathing >
// Cooldown > Listening.
Visual selectVisual(const PolicyInput& in);

}  // namespace breathing
}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_BREATHING_POLICY_H

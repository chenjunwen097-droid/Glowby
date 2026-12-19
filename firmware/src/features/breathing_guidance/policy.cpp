#include "features/breathing_guidance/policy.h"

namespace conflict_voice {
namespace breathing {

Visual selectVisual(const PolicyInput& in) {
    if (!in.i2sReady) {
        return Visual::Error;
    }
    if (in.muted) {
        return Visual::Off;
    }
    if (in.conflictHold) {
        return Visual::Conflict;
    }
    if (in.breathing) {
        return Visual::Breathing;
    }
    if (in.cooldown) {
        return Visual::Cooldown;
    }
    return Visual::Listening;
}

}  // namespace breathing
}  // namespace conflict_voice

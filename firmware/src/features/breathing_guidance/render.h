#ifndef CONFLICT_VOICE_BREATHING_RENDER_H
#define CONFLICT_VOICE_BREATHING_RENDER_H

#include <stddef.h>
#include <stdint.h>

#include "core/rgb.h"
#include "features/breathing_guidance/config.h"

namespace conflict_voice {
namespace breathing {

// Deterministic pure 5x5 renderer: 4 s inhale (light expands from the centre
// outward) / 6 s exhale (light contracts from the outside back to the centre),
// warm amber, smooth low-amplitude brightness (bounded by cfg.peakLevel),
// exactly periodic at inhaleMs + exhaleMs. Fills up to min(kPixelCount,
// outCap) pixels and returns that count; out == nullptr or outCap == 0 -> 0.
size_t renderBreathing(uint32_t elapsedMs, const BreathingConfig& cfg,
                       Rgb* out, size_t outCap);

}  // namespace breathing
}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_BREATHING_RENDER_H

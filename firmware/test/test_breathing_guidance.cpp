#include "features/breathing_guidance/config.h"
#include "features/breathing_guidance/policy.h"
#include "features/breathing_guidance/render.h"
#include "features/breathing_guidance/session.h"

#include <cstdio>
#include <cstdlib>

namespace {

int g_checks = 0;
int g_failures = 0;

#define CHECK(cond)                                                       \
    do {                                                                  \
        ++g_checks;                                                       \
        if (cond) {                                                       \
            std::printf("PASS: %s\n", #cond);                             \
        } else {                                                          \
            ++g_failures;                                                 \
            std::printf("FAIL: %s (line %d)\n", #cond, __LINE__);         \
        }                                                                 \
    } while (false)

using conflict_voice::Rgb;
using conflict_voice::kPixelCount;
using conflict_voice::breathing::BreathingConfig;
using conflict_voice::breathing::PolicyInput;
using conflict_voice::breathing::Session;
using conflict_voice::breathing::Visual;
using conflict_voice::breathing::renderBreathing;
using conflict_voice::breathing::selectVisual;

constexpr uint32_t kCap = 60000;

void testSessionEnterStopIdle() {
    BreathingConfig cfg;
    CHECK(cfg.inhaleMs == 4000);
    CHECK(cfg.exhaleMs == 6000);
    CHECK(cfg.capMs == kCap);
    CHECK(cfg.peakLevel == 64);

    Session s(cfg);
    CHECK(!s.active());
    CHECK(s.elapsedMs(500) == 0);
    CHECK(!s.stop());            // stop while inactive is a no-op
    CHECK(!s.onConflict());      // no active session to clear

    CHECK(s.start(1000));        // enter from idle allowed at any time
    CHECK(s.active());
    CHECK(s.elapsedMs(1000) == 0);
    CHECK(s.elapsedMs(3500) == 2500);
    CHECK(!s.start(1500));       // idempotent: no-op while active, cap not reset
    CHECK(s.elapsedMs(3500) == 2500);

    CHECK(s.stop());
    CHECK(!s.active());
    CHECK(!s.stop());
    CHECK(s.elapsedMs(4000) == 0);

    CHECK(s.start(4000));        // fresh session after stop
    CHECK(s.active());
    CHECK(s.elapsedMs(4000) == 0);
}

void testSessionCap() {
    Session s;  // default config: cap 60 s
    CHECK(s.start(10000));
    CHECK(!s.poll(10000 + kCap - 1));  // one ms before cap: still active
    CHECK(s.active());
    CHECK(s.poll(10000 + kCap));       // exact boundary expires
    CHECK(!s.active());
    CHECK(!s.poll(10000 + kCap + 1));  // stays inactive

    // Re-start while active must not extend the original deadline.
    CHECK(s.start(20000));
    CHECK(!s.start(50000));
    CHECK(!s.poll(20000 + kCap - 1));
    CHECK(s.active());
    CHECK(s.poll(20000 + kCap));
    CHECK(!s.active());

    // After expiry a new start begins a fresh session and new timer.
    CHECK(s.start(80000));
    CHECK(s.active());
    CHECK(!s.poll(80000 + kCap - 1));
    CHECK(s.poll(80000 + kCap));
    CHECK(!s.active());
}

void testSessionConflictMute() {
    Session s;
    CHECK(s.start(1000));
    CHECK(s.onConflict());       // clears active session
    CHECK(!s.active());
    CHECK(!s.onConflict());
    CHECK(s.start(2000));        // a later start after conflict is allowed
    CHECK(s.active());

    CHECK(s.onMuteEnter());      // clears active session
    CHECK(!s.active());
    CHECK(s.muted());
    CHECK(!s.start(3000));       // muted: rejected and not cached
    CHECK(!s.active());
    CHECK(!s.onMuteEnter());     // already cleared
    s.onMuteRelease();
    CHECK(!s.muted());
    CHECK(!s.active());          // never auto-resumes on release
    CHECK(s.start(4000));        // needs a fresh explicit start
    CHECK(s.active());
}

void testRenderShapeAndBounds() {
    BreathingConfig cfg;
    Rgb buf[kPixelCount];
    CHECK(renderBreathing(0, cfg, nullptr, kPixelCount) == 0);
    CHECK(renderBreathing(0, cfg, buf, 0) == 0);
    CHECK(renderBreathing(0, cfg, buf, kPixelCount) == kPixelCount);
    CHECK(renderBreathing(0, cfg, buf, 5) == 5);

    // Amber hue, bounded peak, across the whole 10 s cycle.
    Rgb prev[kPixelCount];
    renderBreathing(0, cfg, prev, kPixelCount);
    bool amberOk = true;
    bool boundOk = true;
    uint32_t maxChannel = 0;
    for (uint32_t t = 0; t < 10000; t += 50) {
        CHECK(renderBreathing(t, cfg, buf, kPixelCount) == kPixelCount);
        for (size_t i = 0; i < kPixelCount; ++i) {
            if (!(buf[i].r >= buf[i].g && buf[i].g >= buf[i].b)) amberOk = false;
            if (buf[i].r > cfg.peakLevel || buf[i].g > cfg.peakLevel ||
                buf[i].b > cfg.peakLevel) {
                boundOk = false;
            }
            if (buf[i].r > maxChannel) maxChannel = buf[i].r;
        }
    }
    CHECK(amberOk);
    CHECK(boundOk);
    CHECK(maxChannel == cfg.peakLevel);  // reaches but never exceeds the cap

    // At full inhale end, R > G > B and R > 0 for a lit pixel.
    renderBreathing(3999, cfg, buf, kPixelCount);
    CHECK(buf[12].r > buf[12].g && buf[12].g > buf[12].b && buf[12].r > 0);
    CHECK(buf[12].r <= 64);

    // Periodicity: every 10 s cycle frame repeats exactly.
    const uint32_t samples[] = {0, 500, 1234, 3999, 4000, 7777, 9999};
    for (uint32_t t : samples) {
        Rgb a[kPixelCount];
        Rgb b[kPixelCount];
        renderBreathing(t, cfg, a, kPixelCount);
        renderBreathing(t + 10000, cfg, b, kPixelCount);
        bool same = true;
        for (size_t i = 0; i < kPixelCount; ++i) {
            if (a[i].r != b[i].r || a[i].g != b[i].g || a[i].b != b[i].b) same = false;
        }
        CHECK(same);
    }
}

void testRenderRadialOrder() {
    BreathingConfig cfg;
    Rgb buf[kPixelCount];

    // Inhale early: centre (index 12) is lit before the corner (index 0).
    renderBreathing(600, cfg, buf, kPixelCount);
    CHECK(buf[12].r > 0);
    CHECK(buf[0].r == 0);
    CHECK(buf[12].r >= buf[6].r);
    CHECK(buf[6].r >= buf[0].r);  // mid ring never brighter than centre

    // Inhale late: all rings lit, centre still >= mid >= edge.
    renderBreathing(3900, cfg, buf, kPixelCount);
    CHECK(buf[12].r > 0 && buf[0].r > 0);
    CHECK(buf[12].r >= buf[0].r);

    // Exhale late: the edge fades before the centre.
    renderBreathing(4000 + 5400, cfg, buf, kPixelCount);
    CHECK(buf[0].r == 0);
    CHECK(buf[6].r == 0);
    CHECK(buf[12].r > 0);

    // Cycle end: all dark again (smooth hand-off to the next inhale).
    renderBreathing(9999, cfg, buf, kPixelCount);
    CHECK(buf[12].r == 0 && buf[0].r == 0);
    renderBreathing(0 + 10000, cfg, buf, kPixelCount);
    CHECK(buf[12].r == 0 && buf[0].r == 0);
}

void testRenderSmoothNoFlash() {
    BreathingConfig cfg;
    Rgb prev[kPixelCount];
    Rgb cur[kPixelCount];
    renderBreathing(0, cfg, prev, kPixelCount);
    bool allZeroAtStart = true;
    for (size_t i = 0; i < kPixelCount; ++i) {
        if (prev[i].r != 0) allZeroAtStart = false;
    }
    CHECK(allZeroAtStart);

    bool smooth = true;
    uint32_t maxDelta = 0;
    bool fullJump = false;
    for (uint32_t t = 100; t < 10000; t += 100) {
        renderBreathing(t, cfg, cur, kPixelCount);
        for (size_t i = 0; i < kPixelCount; ++i) {
            const uint32_t a = prev[i].r;
            const uint32_t b = cur[i].r;
            const uint32_t d = (a > b) ? (a - b) : (b - a);
            if (d > maxDelta) maxDelta = d;
            if (d > 8) smooth = false;
            if (a == 0 && b == cfg.peakLevel) fullJump = true;
        }
        for (size_t i = 0; i < kPixelCount; ++i) prev[i] = cur[i];
    }
    CHECK(smooth);
    CHECK(!fullJump);
    std::printf("max adjacent r delta over 100 ms ticks: %lu\n",
                static_cast<unsigned long>(maxDelta));
}

void testRenderCustomConfig() {
    BreathingConfig cfg;
    cfg.inhaleMs = 1000;
    cfg.exhaleMs = 1000;
    cfg.peakLevel = 20;
    Rgb buf[kPixelCount];
    renderBreathing(1500, cfg, buf, kPixelCount);
    bool ok = true;
    for (size_t i = 0; i < kPixelCount; ++i) {
        if (buf[i].r > 20 || buf[i].g > 20 || buf[i].b > 20) ok = false;
        if (!(buf[i].r >= buf[i].g && buf[i].g >= buf[i].b)) ok = false;
    }
    CHECK(ok);
    Rgb a[kPixelCount];
    Rgb b[kPixelCount];
    renderBreathing(321, cfg, a, kPixelCount);
    renderBreathing(321 + 2000, cfg, b, kPixelCount);
    bool same = true;
    for (size_t i = 0; i < kPixelCount; ++i) {
        if (a[i].r != b[i].r || a[i].g != b[i].g || a[i].b != b[i].b) same = false;
    }
    CHECK(same);

    // Zero period is safe: all dark.
    cfg.inhaleMs = 0;
    cfg.exhaleMs = 0;
    CHECK(renderBreathing(123, cfg, buf, kPixelCount) == kPixelCount);
    bool dark = true;
    for (size_t i = 0; i < kPixelCount; ++i) {
        if (buf[i].r != 0 || buf[i].g != 0 || buf[i].b != 0) dark = false;
    }
    CHECK(dark);
}

void testPolicyOrder() {
    PolicyInput in;
    in.i2sReady = true;
    CHECK(selectVisual(in) == Visual::Listening);

    in.cooldown = true;
    CHECK(selectVisual(in) == Visual::Cooldown);

    in.breathing = true;
    CHECK(selectVisual(in) == Visual::Breathing);

    in.conflictHold = true;
    CHECK(selectVisual(in) == Visual::Conflict);

    in.muted = true;
    CHECK(selectVisual(in) == Visual::Off);

    in.i2sReady = false;
    CHECK(selectVisual(in) == Visual::Error);

    // Breathing alone outranks cooldown/listening; muted outranks conflict.
    PolicyInput p;
    p.i2sReady = true;
    p.breathing = true;
    p.cooldown = true;
    CHECK(selectVisual(p) == Visual::Breathing);
    p.conflictHold = true;
    CHECK(selectVisual(p) == Visual::Conflict);
    p.muted = true;
    CHECK(selectVisual(p) == Visual::Off);
    p.muted = false;
    p.conflictHold = false;
    p.breathing = false;
    CHECK(selectVisual(p) == Visual::Cooldown);
    p.cooldown = false;
    CHECK(selectVisual(p) == Visual::Listening);
    p.i2sReady = false;
    p.muted = true;
    CHECK(selectVisual(p) == Visual::Error);
}

}  // namespace

int main() {
    testSessionEnterStopIdle();
    testSessionCap();
    testSessionConflictMute();
    testRenderShapeAndBounds();
    testRenderRadialOrder();
    testRenderSmoothNoFlash();
    testRenderCustomConfig();
    testPolicyOrder();

    std::printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}

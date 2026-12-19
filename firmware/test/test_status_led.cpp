#include "features/status_led/status_led.h"

#include <cstdio>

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
            std::printf("FAIL: %s (line %d)\n", #cond, __LINE__);          \
        }                                                                 \
    } while (false)

using conflict_voice::LedState;
using conflict_voice::Rgb;
using conflict_voice::averageColor;
using conflict_voice::kPixelCount;
using conflict_voice::renderPattern;

void testCountsAndSafety() {
    Rgb buf[kPixelCount];
    CHECK(renderPattern(LedState::Listening, 0, buf, kPixelCount) == kPixelCount);
    CHECK(renderPattern(LedState::Listening, 0, buf, 5) == 5);
    CHECK(renderPattern(LedState::Listening, 0, nullptr, kPixelCount) == 0);
    CHECK(renderPattern(LedState::Listening, 0, buf, 0) == 0);
}

void testOffAndMute() {
    Rgb buf[kPixelCount];
    renderPattern(LedState::Off, 0, buf, kPixelCount);
    Rgb avg = averageColor(buf, kPixelCount);
    CHECK(avg.r == 0 && avg.g == 0 && avg.b == 0);
}

void testConflictDominantRed() {
    Rgb buf[kPixelCount];
    for (uint32_t t = 0; t < 16; ++t) {
        renderPattern(LedState::Conflict, t, buf, kPixelCount);
        Rgb avg = averageColor(buf, kPixelCount);
        CHECK(avg.r >= avg.g && avg.r >= avg.b);
        CHECK(avg.g == 0 && avg.b == 0);
    }
}

void testErrorCheckerboard() {
    Rgb buf[kPixelCount];
    CHECK(renderPattern(LedState::Error, 0, buf, kPixelCount) == kPixelCount);
    CHECK(buf[0].r > 0 && buf[0].b == 0);   // (0,0) red
    CHECK(buf[1].b > 0 && buf[1].r == 0);   // (0,1) blue
    CHECK(buf[5].b > 0 && buf[5].r == 0);   // (1,0) blue
    CHECK(buf[6].r > 0 && buf[6].b == 0);   // (1,1) red
}

void testCooldownAmber() {
    Rgb buf[kPixelCount];
    renderPattern(LedState::Cooldown, 4, buf, kPixelCount);
    Rgb avg = averageColor(buf, kPixelCount);
    CHECK(avg.r >= avg.g && avg.g >= avg.b);
}

void testListeningHasSweep() {
    Rgb buf[kPixelCount];
    renderPattern(LedState::Listening, 3, buf, kPixelCount);
    CHECK(buf[3].r >= buf[10].r);  // swept pixel brighter than a neighbor
}

void testAverageSafety() {
    CHECK(averageColor(nullptr, 5).r == 0);
    Rgb one{10, 20, 30};
    Rgb avg = averageColor(&one, 1);
    CHECK(avg.r == 10 && avg.g == 20 && avg.b == 30);
}

}  // namespace

int main() {
    testCountsAndSafety();
    testOffAndMute();
    testConflictDominantRed();
    testErrorCheckerboard();
    testCooldownAmber();
    testListeningHasSweep();
    testAverageSafety();

    std::printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}

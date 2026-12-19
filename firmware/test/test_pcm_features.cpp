#include "features/conflict_monitor/pcm_features.h"

#include <cstdio>
#include <limits>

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

void testExtractHigh16() {
    using conflict_voice::extractHigh16;
    CHECK(extractHigh16(0) == 0);
    CHECK(extractHigh16(std::numeric_limits<int32_t>::max()) == 0x7fff);
    CHECK(extractHigh16(std::numeric_limits<int32_t>::min()) == -32768);
    CHECK(extractHigh16(static_cast<int32_t>(0x12345678)) == 0x1234);
}

void testSelectChannelByEnergy() {
    using conflict_voice::Channel;
    using conflict_voice::selectChannelByEnergy;

    {
        const int32_t frames[] = {1000, 1, 1000, 1, 1000, 1};
        CHECK(selectChannelByEnergy(frames, 3) == Channel::Left);
    }
    {
        const int32_t frames[] = {1, 1000, 1, 1000, 1, 1000};
        CHECK(selectChannelByEnergy(frames, 3) == Channel::Right);
    }
    {
        const int32_t frames[] = {7, 7, 7, 7};
        CHECK(selectChannelByEnergy(frames, 2) == Channel::Left);
    }
    // Regression: extreme magnitudes must saturate, not wrap negative
    // and invert the choice (old code judged these backwards).
    {
        const int32_t hi = std::numeric_limits<int32_t>::max();
        const int32_t frames[] = {hi, 0, hi, 0, hi, 0, hi, 0};
        CHECK(selectChannelByEnergy(frames, 4) == Channel::Left);
    }
    {
        const int32_t hi = std::numeric_limits<int32_t>::max();
        const int32_t frames[] = {0, hi, 0, hi, 0, hi, 0, hi};
        CHECK(selectChannelByEnergy(frames, 4) == Channel::Right);
    }
}

void testFramesToMonoGolden() {
    using conflict_voice::framesToMono;

    // Right channel carries more energy, so the golden output is its high words.
    {
        const int32_t frames[] = {
            0x00010000, 0x00020000,
            0x00030000, 0x00040000,
            0x00050000, 0x00060000,
        };
        int16_t out[8] = {};
        const size_t n = framesToMono(frames, 3, out, 8);
        CHECK(n == 3);
        CHECK(out[0] == 2);
        CHECK(out[1] == 4);
        CHECK(out[2] == 6);
    }
    {
        const int32_t frames[] = {
            0x00090000, 0x00010000,
            0x00090000, 0x00010000,
        };
        int16_t out[4] = {};
        const size_t n = framesToMono(frames, 2, out, 4);
        CHECK(n == 2);
        CHECK(out[0] == 9);
        CHECK(out[1] == 9);
    }
}

void testCapacityLimit() {
    using conflict_voice::framesToMono;

    const int32_t frames[] = {
        0x00010000, 0x00020000,
        0x00030000, 0x00040000,
        0x00050000, 0x00060000,
    };
    int16_t out[5] = {11, 22, 33, 44, 55};
    const size_t n = framesToMono(frames, 3, out, 2);
    CHECK(n == 2);
    CHECK(out[0] == 2);
    CHECK(out[1] == 4);
    CHECK(out[2] == 33);
    CHECK(out[3] == 44);
    CHECK(out[4] == 55);
}

void testNullAndZeroSafety() {
    using conflict_voice::Channel;
    using conflict_voice::framesToMono;
    using conflict_voice::selectChannelByEnergy;

    CHECK(selectChannelByEnergy(nullptr, 3) == Channel::Left);
    CHECK(selectChannelByEnergy(nullptr, 0) == Channel::Left);

    const int32_t frames[] = {1, 2};
    CHECK(selectChannelByEnergy(frames, 0) == Channel::Left);

    int16_t out[2] = {7, 8};
    CHECK(framesToMono(nullptr, 3, out, 2) == 0);
    CHECK(framesToMono(frames, 2, nullptr, 2) == 0);
    CHECK(framesToMono(frames, 0, out, 2) == 0);
    CHECK(out[0] == 7 && out[1] == 8);
}

}  // namespace

int main() {
    testExtractHigh16();
    testSelectChannelByEnergy();
    testFramesToMonoGolden();
    testCapacityLimit();
    testNullAndZeroSafety();

    std::printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}

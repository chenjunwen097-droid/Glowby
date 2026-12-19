#include "features/conflict_monitor/feature_frontend.h"

#include <cmath>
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
            std::printf("FAIL: %s (line %d)\n", #cond, __LINE__);         \
        }                                                                 \
    } while (false)

using conflict_voice::AcousticFrontend;
using conflict_voice::FeatureWindow;
using conflict_voice::FrontendConfig;
using conflict_voice::kSilenceDb;

void fill(int16_t* buf, size_t n, int16_t v) {
    for (size_t i = 0; i < n; ++i) buf[i] = v;
}

bool approx(double a, double b, double eps) { return std::fabs(a - b) <= eps; }

void testSilenceAndActivity() {
    AcousticFrontend fe;
    int16_t chunk[800];
    FeatureWindow out[2];

    fill(chunk, 800, 0);
    CHECK(fe.feed(chunk, 800, out, 2) == 1);
    CHECK(out[0].startMs == 0);
    CHECK(out[0].durationMs == 50);
    CHECK(out[0].rmsDb == kSilenceDb);
    CHECK(!out[0].speech);
    CHECK(!out[0].turnStart);

    // Constant 1000 -> rms = 1000 -> -30.3 dBFS, above -45 gate.
    fill(chunk, 800, 1000);
    CHECK(fe.feed(chunk, 800, out, 2) == 1);
    CHECK(out[0].startMs == 50);
    CHECK(approx(out[0].rmsDb, 20.0 * std::log10(1000.0 / 32768.0), 0.05));
    CHECK(out[0].speech);
    CHECK(!out[0].turnStart);  // first speech run has no preceding gap

    // Value 100 -> -50.3 dBFS, below gate.
    fill(chunk, 800, 100);
    CHECK(fe.feed(chunk, 800, out, 2) == 1);
    CHECK(!out[0].speech);
    CHECK(out[0].turnStart == false);
}

void testGateBoundary() {
    FrontendConfig cfg;  // speechGateDbfs = -45
    AcousticFrontend fe(cfg);
    int16_t chunk[800];
    FeatureWindow out[1];

    // 190 -> -44.73 dBFS (passes gate); 180 -> -45.20 dBFS (fails).
    fill(chunk, 800, 190);
    CHECK(fe.feed(chunk, 800, out, 1) == 1);
    CHECK(out[0].speech);
    CHECK(approx(out[0].rmsDb, 20.0 * std::log10(190.0 / 32768.0), 0.05));

    AcousticFrontend fe2(cfg);
    fill(chunk, 800, 180);
    CHECK(fe2.feed(chunk, 800, out, 1) == 1);
    CHECK(!out[0].speech);
    CHECK(approx(out[0].rmsDb, 20.0 * std::log10(180.0 / 32768.0), 0.05));
}

void testTurnGaps() {
    AcousticFrontend fe;
    int16_t chunk[800];
    FeatureWindow out[1];

    // speech (first run)
    fill(chunk, 800, 1000);
    fe.feed(chunk, 800, out, 1);
    CHECK(out[0].speech && !out[0].turnStart);

    // one silence window -> 50 ms
    fill(chunk, 800, 0);
    fe.feed(chunk, 800, out, 1);
    CHECK(!out[0].speech);

    fill(chunk, 800, 1000);
    CHECK(fe.feed(chunk, 800, out, 1) == 1);
    CHECK(out[0].speech && out[0].turnStart);
    CHECK(out[0].gapMs == 50);
    CHECK(out[0].startMs == 100);

    // two windows below gate -> 100 ms gap
    fill(chunk, 800, 0);
    fe.feed(chunk, 800, out, 1);
    fill(chunk, 800, 100);
    fe.feed(chunk, 800, out, 1);
    fill(chunk, 800, 1000);
    CHECK(fe.feed(chunk, 800, out, 1) == 1);
    CHECK(out[0].speech && out[0].turnStart);
    CHECK(out[0].gapMs == 100);
    CHECK(out[0].startMs == 250);
}

void testChunkSplittingAndReset() {
    AcousticFrontend fe;
    int16_t a[300];
    int16_t b[500];
    FeatureWindow out[2];
    fill(a, 300, 1000);
    fill(b, 500, 1000);

    CHECK(fe.feed(a, 300, out, 2) == 0);
    CHECK(fe.feed(b, 500, out, 2) == 1);
    CHECK(out[0].startMs == 0);
    CHECK(out[0].speech);
    CHECK(approx(out[0].rmsDb, 20.0 * std::log10(1000.0 / 32768.0), 0.05));

    fe.reset();
    CHECK(fe.feed(a, 300, out, 2) == 0);
    CHECK(fe.feed(b, 500, out, 2) == 1);
    CHECK(out[0].startMs == 0);
    CHECK(out[0].speech && !out[0].turnStart);
}

void testCustomWindowAndOutCap() {
    FrontendConfig cfg;
    cfg.windowMs = 100;  // 1600 samples
    AcousticFrontend fe(cfg);
    int16_t buf[1600];
    FeatureWindow out[1];
    fill(buf, 800, 1000);
    CHECK(fe.feed(buf, 800, out, 1) == 0);
    CHECK(fe.feed(buf, 800, out, 1) == 1);
    CHECK(out[0].durationMs == 100);
    CHECK(out[0].startMs == 0);

    // outCap smaller than emitted windows: stream still advances.
    AcousticFrontend fe2;
    int16_t buf2[1600];
    fill(buf2, 1600, 1000);
    CHECK(fe2.feed(buf2, 1600, out, 1) == 1);
    FeatureWindow one[1];
    CHECK(fe2.feed(buf2, 800, one, 1) == 1);
    CHECK(one[0].startMs == 100);  // 2 windows consumed before (0, 50)
}

}  // namespace

int main() {
    testSilenceAndActivity();
    testGateBoundary();
    testTurnGaps();
    testChunkSplittingAndReset();
    testCustomWindowAndOutCap();

    std::printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}

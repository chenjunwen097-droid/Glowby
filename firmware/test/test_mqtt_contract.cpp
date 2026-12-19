#include "features/node_link/contract.h"
#include "features/node_link/event_buffer.h"
#include "features/node_link/mqtt_codec.h"

#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>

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

using namespace conflict_voice;
using namespace conflict_voice::contract;
using namespace conflict_voice::mqtt;

size_t readU16(const uint8_t* p) {
    return (static_cast<size_t>(p[0]) << 8) | p[1];
}

void testTopics() {
    char buf[128];
    CHECK(buildTopic(buf, sizeof(buf), "pair1", "A", TopicKind::Event));
    CHECK(strcmp(buf, "pet/pair1/A/conflict/event") == 0);
    CHECK(buildTopic(buf, sizeof(buf), "pair1", "B", TopicKind::Cmd));
    CHECK(strcmp(buf, "pet/pair1/B/conflict/cmd") == 0);
    CHECK(buildTopic(buf, sizeof(buf), "family_2-x", "A", TopicKind::State));
    CHECK(strcmp(buf, "pet/family_2-x/A/conflict/state") == 0);

    CHECK(!buildTopic(buf, sizeof(buf), "", "A", TopicKind::Event));
    CHECK(!buildTopic(buf, sizeof(buf), nullptr, "A", TopicKind::Event));
    CHECK(!buildTopic(buf, sizeof(buf), "bad/slash", "A", TopicKind::Event));
    CHECK(!buildTopic(buf, sizeof(buf), "bad space", "A", TopicKind::Event));
    CHECK(!buildTopic(buf, sizeof(buf), "plus+", "A", TopicKind::Event));
    CHECK(!buildTopic(buf, sizeof(buf), "hash#", "A", TopicKind::Event));
    CHECK(!buildTopic(buf, sizeof(buf), "pair1", "C", TopicKind::Event));
    CHECK(!buildTopic(buf, sizeof(buf), "pair1", "AB", TopicKind::Event));
    CHECK(!buildTopic(buf, sizeof(buf), "pair1", nullptr, TopicKind::Event));
}

void testTopicInvalidBuffers() {
    char small[8];
    CHECK(!buildTopic(small, sizeof(small), "pair1", "A", TopicKind::Event));
    CHECK(!buildTopic(nullptr, 64, "pair1", "A", TopicKind::Event));
    CHECK(!buildTopic(small, 0, "pair1", "A", TopicKind::Event));
    char longPair[40];
    for (int i = 0; i < 33; ++i) longPair[i] = 'a';
    longPair[33] = '\0';
    char buf[128];
    CHECK(!buildTopic(buf, sizeof(buf), longPair, "A", TopicKind::Event));

    // Valid 32-char pair is accepted.
    longPair[32] = '\0';
    CHECK(buildTopic(buf, sizeof(buf), longPair, "A", TopicKind::Event));
}

void testEventId() {
    char buf[96];
    CHECK(buildEventId(buf, sizeof(buf), "pair1", "A", 1700000000000ULL, 1));
    CHECK(strcmp(buf, "cv-pair1-A-1700000000000-1") == 0);
    CHECK(isValidEventId(buf));
    CHECK(!isValidEventId(""));
    CHECK(!isValidEventId("has space"));
    CHECK(!isValidEventId(nullptr));
    CHECK(!buildEventId(buf, 8, "pair1", "A", 1, 1));
    CHECK(buf[0] == '\0');
    CHECK(!buildEventId(buf, sizeof(buf), "pa ir", "A", 1, 1));
    CHECK(!buildEventId(buf, sizeof(buf), "pair1", "Z", 1, 1));
}

void testEventPayload() {
    EventMessage msg;
    strcpy(msg.eventId, "cv-pair1-A-1700000000000-1");
    strcpy(msg.pairId, "pair1");
    strcpy(msg.slot, "A");
    msg.timestamp = 1700000000000ULL;
    msg.durationMs = 3000;
    msg.confidence = 0.75f;

    char out[512];
    CHECK(buildEventPayload(out, sizeof(out), msg));
    const std::string expected =
        "{\"eventId\":\"cv-pair1-A-1700000000000-1\",\"pairId\":\"pair1\","
        "\"slot\":\"A\",\"timestamp\":1700000000000,\"stage\":\"detected\","
        "\"confidence\":0.750,\"durationMs\":3000}";
    CHECK(std::string(out) == expected);
    CHECK(std::strstr(out, "audio") == nullptr);
    CHECK(std::strstr(out, "pcm") == nullptr);
    CHECK(std::strstr(out, "transcript") == nullptr);
    CHECK(std::strstr(out, "samples") == nullptr);
    CHECK(std::strlen(out) <= kMaxPayloadLen);

    // Boundary confidence values accepted.
    msg.confidence = 0.0f;
    CHECK(buildEventPayload(out, sizeof(out), msg));
    msg.confidence = 1.0f;
    CHECK(buildEventPayload(out, sizeof(out), msg));

    // Invalid confidence rejected.
    msg.confidence = -0.01f;
    CHECK(!buildEventPayload(out, sizeof(out), msg));
    msg.confidence = 1.01f;
    CHECK(!buildEventPayload(out, sizeof(out), msg));
    msg.confidence = std::nanf("");
    CHECK(!buildEventPayload(out, sizeof(out), msg));
    msg.confidence = 0.5f;

    // Invalid identifiers rejected.
    EventMessage bad = msg;
    bad.eventId[0] = '\0';
    CHECK(!buildEventPayload(out, sizeof(out), bad));
    bad = msg;
    strcpy(bad.eventId, "bad id");
    CHECK(!buildEventPayload(out, sizeof(out), bad));
    bad = msg;
    strcpy(bad.slot, "C");
    CHECK(!buildEventPayload(out, sizeof(out), bad));
    bad = msg;
    strcpy(bad.pairId, "bad/pair");
    CHECK(!buildEventPayload(out, sizeof(out), bad));

    // Buffer too small / null.
    CHECK(!buildEventPayload(out, 20, msg));
    CHECK(!buildEventPayload(nullptr, 512, msg));
}

void testStatePayload() {
    char out[64];
    CHECK(buildStatePayload(out, sizeof(out), true, false));
    CHECK(strcmp(out, "{\"status\":\"online\",\"breathing\":false}") == 0);
    CHECK(buildStatePayload(out, sizeof(out), true, true));
    CHECK(strcmp(out, "{\"status\":\"online\",\"breathing\":true}") == 0);
    // Offline always reports breathing:false (LWT form).
    CHECK(buildStatePayload(out, sizeof(out), false, false));
    CHECK(strcmp(out, "{\"status\":\"offline\",\"breathing\":false}") == 0);
    CHECK(buildStatePayload(out, sizeof(out), false, true));
    CHECK(strcmp(out, "{\"status\":\"offline\",\"breathing\":false}") == 0);
    CHECK(!buildStatePayload(out, 5, true, false));
    CHECK(!buildStatePayload(nullptr, 64, true, false));
}

void testCmdParser() {
    CmdMessage cmd;
    const char* a = "{\"cmd\":\"recording\",\"active\":true}";
    CHECK(parseCmdPayload(a, strlen(a), &cmd) && cmd.kind == CmdKind::Recording &&
          cmd.active == true);
    const char* b = " { \"active\" : false , \"cmd\" : \"recording\" } ";
    CHECK(parseCmdPayload(b, strlen(b), &cmd) && cmd.kind == CmdKind::Recording &&
          cmd.active == false);
    const char* c = "{\n\t\"cmd\":\"recording\",\"active\":true\n}";
    CHECK(parseCmdPayload(c, strlen(c), &cmd) && cmd.kind == CmdKind::Recording &&
          cmd.active == true);
    const char* d = "{\"cmd\":\"breathing\",\"active\":true}";
    CHECK(parseCmdPayload(d, strlen(d), &cmd) && cmd.kind == CmdKind::Breathing &&
          cmd.active == true);
    const char* e = "{\"active\":false,\"cmd\":\"breathing\"}";
    CHECK(parseCmdPayload(e, strlen(e), &cmd) && cmd.kind == CmdKind::Breathing &&
          cmd.active == false);

    const char* bad[] = {
        "",
        "{",
        "{}",
        "[]",
        "{\"cmd\":\"recording\"}",
        "{\"active\":true}",
        "{\"cmd\":\"other\",\"active\":true}",
        "{\"cmd\":\"recording\",\"active\":\"true\"}",
        "{\"cmd\":\"recording\",\"active\":1}",
        "{\"cmd\":\"recording\",\"active\":TRUE}",
        "{\"cmd\":\"recording\",\"active\":true,\"extra\":1}",
        "{\"cmd\":\"recording\",\"cmd\":\"recording\",\"active\":true}",
        "{\"cmd\":\"recording\",\"active\":true} x",
        "{\"cmd\":\"recording\",\"active\":true",
        "{\"cmd\":\"recording\",\"active\":true,}",
        "{\"cmd\":\"record\\\"ing\",\"active\":true}",
        "{\"cmd\":\"breathing\"}",
        "{\"cmd\":\"breathing\",\"active\":1}",
        "{\"cmd\":\"breathing\",\"active\":\"true\"}",
        "{\"cmd\":\"breathing\",\"active\":true,\"extra\":true}",
        "{\"cmd\":\"breath\",\"active\":true}",
    };
    bool allRejected = true;
    for (const char* s : bad) {
        if (parseCmdPayload(s, strlen(s), &cmd)) {
            allRejected = false;
            std::printf("unexpected accept: %s\n", s);
        }
    }
    CHECK(allRejected);
    CHECK(!parseCmdPayload(nullptr, 5, &cmd));
    CHECK(!parseCmdPayload(a, strlen(a), nullptr));
    CHECK(!parseCmdPayload(a, 0, &cmd));
    // truncated length must fail
    CHECK(!parseCmdPayload(a, strlen(a) - 1, &cmd));
}

void testDedup() {
    EventDedup d;
    CHECK(d.size() == 0);
    CHECK(d.accept("id-1"));
    CHECK(!d.accept("id-1"));
    CHECK(d.contains("id-1"));
    CHECK(d.size() == 1);
    CHECK(!d.accept(""));
    CHECK(!d.accept(nullptr));
    std::string tooLong(65, 'a');
    CHECK(!d.accept(tooLong.c_str()));

    d.clear();
    CHECK(d.size() == 0 && !d.contains("id-1"));

    bool ok = true;
    char id[16];
    for (int i = 0; i < 32; ++i) {
        std::snprintf(id, sizeof(id), "id%d", i);
        if (!d.accept(id)) ok = false;
    }
    CHECK(ok && d.size() == 32);
    CHECK(!d.accept("id0"));  // still present
    CHECK(d.accept("id32"));  // evicts id0
    CHECK(d.size() == 32);
    CHECK(!d.contains("id0"));
    CHECK(d.accept("id0"));   // evicts id1, re-accepted
    CHECK(!d.contains("id1"));
}

void testOfflineQueue() {
    OfflineEventQueue q;
    CHECK(q.empty() && q.size() == 0 && q.droppedCount() == 0);
    char out[300];
    CHECK(!q.peek(out, sizeof(out)));
    CHECK(!q.pop(out, sizeof(out)));
    CHECK(!q.push(nullptr));
    CHECK(!q.push(""));
    std::string longPayload(257, 'x');
    CHECK(!q.push(longPayload.c_str()));
    std::string maxPayload(256, 'y');
    CHECK(q.push(maxPayload.c_str()));
    q.clear();
    CHECK(q.empty() && q.droppedCount() == 0);

    CHECK(q.push("p1"));
    CHECK(q.push("p2"));
    CHECK(q.size() == 2);
    CHECK(q.peek(out, sizeof(out)) && strcmp(out, "p1") == 0);
    CHECK(q.pop(out, sizeof(out)) && strcmp(out, "p1") == 0);
    CHECK(q.size() == 1);
    q.pop();
    CHECK(q.empty());

    char payload[16];
    for (int i = 0; i < 40; ++i) {
        std::snprintf(payload, sizeof(payload), "e%d", i);
        if (!q.push(payload)) break;
    }
    CHECK(q.size() == 32);
    CHECK(q.droppedCount() == 8);
    CHECK(q.peek(out, sizeof(out)) && strcmp(out, "e8") == 0);
    int popped = 0;
    std::string last;
    while (q.pop(out, sizeof(out))) {
        last = out;
        ++popped;
    }
    CHECK(popped == 32);
    CHECK(last == "e39");
    CHECK(q.empty());
    CHECK(!q.peek(out, 3));  // buffer too small for item
}

void testRemainingLength() {
    const uint32_t vals[] = {0, 1, 127, 128, 16383, 16384, 2097151, 2097152, 268435455};
    const size_t expectBytes[] = {1, 1, 1, 2, 2, 3, 3, 4, 4};
    for (size_t i = 0; i < sizeof(vals) / sizeof(vals[0]); ++i) {
        uint8_t buf[4] = {};
        const size_t n = encodeRemainingLength(vals[i], buf);
        CHECK(n == expectBytes[i]);
        uint32_t decoded = 0;
        size_t used = 0;
        CHECK(decodeRemainingLength(buf, n, &decoded, &used));
        CHECK(decoded == vals[i] && used == n);
    }
    uint8_t dummy[4];
    CHECK(encodeRemainingLength(268435456u, dummy) == 0);

    const uint8_t incomplete[] = {0x80};
    uint32_t v = 0;
    size_t used = 0;
    CHECK(!decodeRemainingLength(incomplete, 1, &v, &used));
    const uint8_t tooLong[] = {0x80, 0x80, 0x80, 0x80};
    CHECK(!decodeRemainingLength(tooLong, 4, &v, &used));
    CHECK(!decodeRemainingLength(nullptr, 1, &v, &used));

    // Known encoding for 128 = 0x80 0x01.
    uint8_t b128[4] = {};
    CHECK(encodeRemainingLength(128, b128) == 2);
    CHECK(b128[0] == 0x80 && b128[1] == 0x01);
}

void testConnectPacket() {
    uint8_t buf[256];
    const char* willTopic = "pet/pair1/A/conflict/state";
    const char* willMsg = "{\"status\":\"offline\"}";
    const size_t n =
        buildConnect(buf, sizeof(buf), "cid-1", willTopic, willMsg, 20, true, 1,
                     true);
    CHECK(n > 0);
    FixedHeader h;
    CHECK(parseFixedHeader(buf, n, &h));
    CHECK(h.type == kTypeConnect && h.flags == 0);
    CHECK(h.headerSize + h.remainingLength == n);

    size_t o = h.headerSize;
    CHECK(o + 10 <= n);
    CHECK(buf[o] == 0x00 && buf[o + 1] == 0x04);
    CHECK(memcmp(buf + o + 2, "MQTT", 4) == 0);
    o += 6;
    CHECK(buf[o] == 4);        // protocol level 3.1.1
    CHECK(buf[o + 1] == 0x2E); // clean + will flag + will QoS1 + will retain
    o += 2;
    CHECK(readU16(buf + o) == 20);
    o += 2;
    CHECK(readU16(buf + o) == 5 && memcmp(buf + o + 2, "cid-1", 5) == 0);
    o += 2 + 5;
    CHECK(readU16(buf + o) == strlen(willTopic) &&
          memcmp(buf + o + 2, willTopic, strlen(willTopic)) == 0);
    o += 2 + strlen(willTopic);
    CHECK(readU16(buf + o) == strlen(willMsg) &&
          memcmp(buf + o + 2, willMsg, strlen(willMsg)) == 0);
    o += 2 + strlen(willMsg);
    CHECK(o == n);

    // No-will variant.
    const size_t n2 = buildConnect(buf, sizeof(buf), "cid-1", nullptr, nullptr, 30,
                                   false, 0, true);
    CHECK(n2 > 0);
    CHECK(parseFixedHeader(buf, n2, &h) && h.type == kTypeConnect);
    o = h.headerSize + 10;
    CHECK(buf[h.headerSize + 7] == 0x02);  // only clean session
    CHECK(readU16(buf + h.headerSize + 8) == 30);
    CHECK(readU16(buf + o) == 5 && n2 == o + 2 + 5);

    // Invalid arguments.
    CHECK(buildConnect(nullptr, 256, "cid", nullptr, nullptr, 20, false, 0, true) == 0);
    CHECK(buildConnect(buf, sizeof(buf), nullptr, nullptr, nullptr, 20, false, 0, true) == 0);
    CHECK(buildConnect(buf, sizeof(buf), "", nullptr, nullptr, 20, false, 0, true) == 0);
    CHECK(buildConnect(buf, sizeof(buf), "cid", willTopic, willMsg, 20, true, 2, true) == 0);
    CHECK(buildConnect(buf, 8, "cid", nullptr, nullptr, 20, false, 0, true) == 0);
}

void testPublishPackets() {
    const char* topic = "pet/pair1/A/conflict/event";
    const char* payload = "{\"eventId\":\"e1\"}";
    uint8_t buf[256];
    const size_t n = buildPublish(
        buf, sizeof(buf), topic, reinterpret_cast<const uint8_t*>(payload),
        strlen(payload), 1, false, 42);
    CHECK(n > 0);
    CHECK(buf[0] == 0x32);  // PUBLISH, QoS1, not retained, not dup
    PublishView v;
    CHECK(parsePublish(buf, n, &v));
    CHECK(v.topicLen == strlen(topic) && memcmp(v.topic, topic, v.topicLen) == 0);
    CHECK(v.payloadLen == strlen(payload) &&
          memcmp(v.payload, payload, v.payloadLen) == 0);
    CHECK(v.qos == 1 && v.packetId == 42 && !v.retain && !v.dup);

    // Retained state publish.
    const char* stateTopic = "pet/pair1/A/conflict/state";
    const char* state = "{\"status\":\"online\"}";
    const size_t n2 = buildPublish(buf, sizeof(buf), stateTopic,
                                   reinterpret_cast<const uint8_t*>(state),
                                   strlen(state), 1, true, 7);
    CHECK(n2 > 0);
    CHECK(buf[0] == 0x33);
    CHECK(parsePublish(buf, n2, &v));
    CHECK(v.retain && v.qos == 1 && v.packetId == 7);
    CHECK(v.topicLen == strlen(stateTopic));

    // QoS0 publish has no packet id.
    const size_t n3 = buildPublish(buf, sizeof(buf), topic,
                                   reinterpret_cast<const uint8_t*>(payload),
                                   strlen(payload), 0, false, 0);
    CHECK(n3 > 0 && buf[0] == 0x30);
    CHECK(parsePublish(buf, n3, &v));
    CHECK(v.qos == 0 && v.packetId == 0 && !v.retain);

    // Truncated / wrong type / invalid args.
    CHECK(!parsePublish(buf, n3 - 1, &v));
    uint8_t wrong[4] = {0x40, 0x02, 0x00, 0x01};
    CHECK(!parsePublish(wrong, sizeof(wrong), &v));
    CHECK(buildPublish(buf, sizeof(buf), topic,
                       reinterpret_cast<const uint8_t*>(payload), strlen(payload),
                       2, false, 1) == 0);
    CHECK(buildPublish(buf, sizeof(buf), topic,
                       reinterpret_cast<const uint8_t*>(payload), strlen(payload),
                       1, false, 0) == 0);
    CHECK(buildPublish(buf, sizeof(buf), "", reinterpret_cast<const uint8_t*>(payload),
                       strlen(payload), 1, false, 1) == 0);
    CHECK(buildPublish(buf, sizeof(buf), topic, nullptr, 5, 1, false, 1) == 0);
    CHECK(buildPublish(buf, 4, topic, reinterpret_cast<const uint8_t*>(payload),
                       strlen(payload), 1, false, 1) == 0);
    CHECK(buildPublish(nullptr, 256, topic, reinterpret_cast<const uint8_t*>(payload),
                       strlen(payload), 1, false, 1) == 0);

    // Malformed remaining length rejected during parse.
    const uint8_t bad[] = {0x30, 0xFF, 0xFF, 0xFF, 0xFF, 0x00};
    CHECK(!parsePublish(bad, sizeof(bad), &v));
}

void testOtherPackets() {
    uint8_t buf[128];
    const size_t ackN = buildPuback(buf, sizeof(buf), 0x1234);
    CHECK(ackN == 4 && buf[0] == 0x40 && buf[1] == 0x02 && buf[2] == 0x12 && buf[3] == 0x34);
    uint16_t pid = 0;
    CHECK(parsePubAck(buf, ackN, &pid) && pid == 0x1234);
    CHECK(!parsePubAck(buf, 3, &pid));

    const char* cmdTopic = "pet/pair1/A/conflict/cmd";
    const size_t subN = buildSubscribe(buf, sizeof(buf), 7, cmdTopic, 1);
    CHECK(subN > 0 && buf[0] == 0x82);
    FixedHeader h;
    CHECK(parseFixedHeader(buf, subN, &h));
    CHECK(h.type == kTypeSubscribe && h.flags == 2);
    size_t o = h.headerSize;
    CHECK(readU16(buf + o) == 7);
    o += 2;
    CHECK(readU16(buf + o) == strlen(cmdTopic) &&
          memcmp(buf + o + 2, cmdTopic, strlen(cmdTopic)) == 0);
    o += 2 + strlen(cmdTopic);
    CHECK(buf[o] == 1);
    CHECK(o + 1 == subN);
    CHECK(buildSubscribe(buf, sizeof(buf), 0, cmdTopic, 1) == 0);
    CHECK(buildSubscribe(buf, sizeof(buf), 1, "", 1) == 0);

    CHECK(buildPingreq(buf, sizeof(buf)) == 2 && buf[0] == 0xC0 && buf[1] == 0x00);
    CHECK(buildDisconnect(buf, sizeof(buf)) == 2 && buf[0] == 0xE0 && buf[1] == 0x00);

    const uint8_t connackOk[] = {0x20, 0x02, 0x00, 0x00};
    uint8_t rc = 9;
    CHECK(parseConnAck(connackOk, sizeof(connackOk), &rc) && rc == 0);
    const uint8_t connackBad[] = {0x20, 0x02, 0x00, 0x05};
    CHECK(parseConnAck(connackBad, sizeof(connackBad), &rc) && rc == 5);
    const uint8_t connackShort[] = {0x20, 0x02, 0x00};
    CHECK(!parseConnAck(connackShort, sizeof(connackShort), &rc));
    const uint8_t connackWrongType[] = {0x30, 0x02, 0x00, 0x00};
    CHECK(!parseConnAck(connackWrongType, sizeof(connackWrongType), &rc));
    const uint8_t connackSession[] = {0x20, 0x02, 0x01, 0x00};
    CHECK(parseConnAck(connackSession, sizeof(connackSession), &rc) && rc == 0);
    const uint8_t connackReserved[] = {0x20, 0x02, 0x02, 0x00};
    CHECK(!parseConnAck(connackReserved, sizeof(connackReserved), &rc));
}

}  // namespace

int main() {
    testTopics();
    testTopicInvalidBuffers();
    testEventId();
    testEventPayload();
    testStatePayload();
    testCmdParser();
    testDedup();
    testOfflineQueue();
    testRemainingLength();
    testConnectPacket();
    testPublishPackets();
    testOtherPackets();

    std::printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}

#ifndef CONFLICT_VOICE_MQTT_CODEC_H
#define CONFLICT_VOICE_MQTT_CODEC_H

#include <stddef.h>
#include <stdint.h>

namespace conflict_voice {
namespace mqtt {

constexpr uint8_t kTypeConnect = 1;
constexpr uint8_t kTypeConnAck = 2;
constexpr uint8_t kTypePublish = 3;
constexpr uint8_t kTypePubAck = 4;
constexpr uint8_t kTypeSubscribe = 8;
constexpr uint8_t kTypeSubAck = 9;
constexpr uint8_t kTypePingReq = 12;
constexpr uint8_t kTypePingResp = 13;
constexpr uint8_t kTypeDisconnect = 14;

struct FixedHeader {
    uint8_t type = 0;
    uint8_t flags = 0;
    uint32_t remainingLength = 0;
    size_t headerSize = 0;
};

size_t encodeRemainingLength(uint32_t value, uint8_t out[4]);
bool decodeRemainingLength(const uint8_t* data, size_t len, uint32_t* value,
                           size_t* used);

bool parseFixedHeader(const uint8_t* data, size_t len, FixedHeader* out);

// MQTT 3.1.1 CONNECT. `willTopic` empty/null disables the LWT.
size_t buildConnect(uint8_t* out, size_t cap, const char* clientId,
                    const char* willTopic, const char* willMessage,
                    uint16_t keepAliveSec, bool willRetain, uint8_t willQos,
                    bool cleanSession);

// QoS 0 or 1 PUBLISH. QoS1 requires a non-zero packet id.
size_t buildPublish(uint8_t* out, size_t cap, const char* topic,
                    const uint8_t* payload, size_t payloadLen, uint8_t qos,
                    bool retain, uint16_t packetId);

size_t buildPuback(uint8_t* out, size_t cap, uint16_t packetId);
size_t buildSubscribe(uint8_t* out, size_t cap, uint16_t packetId,
                      const char* topic, uint8_t qos);
size_t buildPingreq(uint8_t* out, size_t cap);
size_t buildDisconnect(uint8_t* out, size_t cap);

struct PublishView {
    const char* topic = nullptr;      // not NUL-terminated
    size_t topicLen = 0;
    const uint8_t* payload = nullptr; // not NUL-terminated
    size_t payloadLen = 0;
    uint8_t qos = 0;
    bool retain = false;
    bool dup = false;
    uint16_t packetId = 0;
};

bool parsePublish(const uint8_t* packet, size_t len, PublishView* out);
bool parseConnAck(const uint8_t* packet, size_t len, uint8_t* returnCode);
bool parsePubAck(const uint8_t* packet, size_t len, uint16_t* packetId);

}  // namespace mqtt
}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_MQTT_CODEC_H

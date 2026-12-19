#include "features/node_link/mqtt_codec.h"

#include <string.h>

namespace conflict_voice {
namespace mqtt {
namespace {

void writeU16(uint8_t* p, uint16_t v) {
    p[0] = static_cast<uint8_t>((v >> 8) & 0xFF);
    p[1] = static_cast<uint8_t>(v & 0xFF);
}

void writeString(uint8_t* p, const char* s, size_t len) {
    writeU16(p, static_cast<uint16_t>(len));
    memcpy(p + 2, s, len);
}

uint16_t readU16(const uint8_t* p) {
    return static_cast<uint16_t>((static_cast<uint16_t>(p[0]) << 8) | p[1]);
}

}  // namespace

size_t encodeRemainingLength(uint32_t value, uint8_t out[4]) {
    if (value > 268435455u) {
        return 0;
    }
    size_t n = 0;
    do {
        uint8_t byte = static_cast<uint8_t>(value % 128u);
        value /= 128u;
        if (value > 0) {
            byte |= 0x80;
        }
        out[n++] = byte;
    } while (value > 0 && n < 4);
    return n;
}

bool decodeRemainingLength(const uint8_t* data, size_t len, uint32_t* value,
                           size_t* used) {
    if (data == nullptr || value == nullptr || len == 0) {
        return false;
    }
    uint32_t multiplier = 1;
    uint32_t accumulated = 0;
    for (size_t i = 0; i < len && i < 4; ++i) {
        const uint8_t byte = data[i];
        accumulated += static_cast<uint32_t>(byte & 0x7F) * multiplier;
        if ((byte & 0x80) == 0) {
            *value = accumulated;
            if (used != nullptr) {
                *used = i + 1;
            }
            return true;
        }
        multiplier *= 128u;
    }
    return false;
}

bool parseFixedHeader(const uint8_t* data, size_t len, FixedHeader* out) {
    if (data == nullptr || out == nullptr || len < 2) {
        return false;
    }
    uint32_t remaining = 0;
    size_t used = 0;
    if (!decodeRemainingLength(data + 1, len - 1, &remaining, &used)) {
        return false;
    }
    out->type = static_cast<uint8_t>((data[0] >> 4) & 0x0F);
    out->flags = static_cast<uint8_t>(data[0] & 0x0F);
    out->remainingLength = remaining;
    out->headerSize = 1 + used;
    return true;
}

size_t buildConnect(uint8_t* out, size_t cap, const char* clientId,
                    const char* willTopic, const char* willMessage,
                    uint16_t keepAliveSec, bool willRetain, uint8_t willQos,
                    bool cleanSession) {
    if (out == nullptr || cap == 0 || clientId == nullptr) {
        return 0;
    }
    const size_t clientLen = strlen(clientId);
    if (clientLen == 0 || clientLen > 65535) {
        return 0;
    }
    const bool hasWill =
        willTopic != nullptr && willTopic[0] != '\0' && willMessage != nullptr;
    if (hasWill && willQos > 1) {
        return 0;
    }
    const size_t willTopicLen = hasWill ? strlen(willTopic) : 0;
    const size_t willMsgLen = hasWill ? strlen(willMessage) : 0;
    if (willTopicLen > 65535 || willMsgLen > 65535) {
        return 0;
    }

    uint32_t remaining = 10u + 2u + static_cast<uint32_t>(clientLen);
    if (hasWill) {
        remaining += 2u + static_cast<uint32_t>(willTopicLen);
        remaining += 2u + static_cast<uint32_t>(willMsgLen);
    }
    uint8_t rl[4];
    const size_t rlLen = encodeRemainingLength(remaining, rl);
    if (rlLen == 0) {
        return 0;
    }
    const size_t total = 1 + rlLen + remaining;
    if (total > cap) {
        return 0;
    }

    uint8_t flags = 0;
    if (cleanSession) flags |= 0x02;
    if (hasWill) {
        flags |= 0x04;
        flags |= static_cast<uint8_t>((willQos & 0x03) << 3);
        if (willRetain) flags |= 0x20;
    }

    size_t o = 0;
    out[o++] = 0x10;  // CONNECT, flags 0
    memcpy(out + o, rl, rlLen);
    o += rlLen;
    writeString(out + o, "MQTT", 4);  // 6 bytes
    o += 6;
    out[o++] = 4;  // protocol level 3.1.1
    out[o++] = flags;
    writeU16(out + o, keepAliveSec);
    o += 2;
    writeString(out + o, clientId, clientLen);
    o += 2 + clientLen;
    if (hasWill) {
        writeString(out + o, willTopic, willTopicLen);
        o += 2 + willTopicLen;
        writeString(out + o, willMessage, willMsgLen);
        o += 2 + willMsgLen;
    }
    return o;
}

size_t buildPublish(uint8_t* out, size_t cap, const char* topic,
                    const uint8_t* payload, size_t payloadLen, uint8_t qos,
                    bool retain, uint16_t packetId) {
    if (out == nullptr || cap == 0 || topic == nullptr) {
        return 0;
    }
    const size_t topicLen = strlen(topic);
    if (topicLen == 0 || topicLen > 65535 || payloadLen > 65535 || qos > 1) {
        return 0;
    }
    if (payload == nullptr && payloadLen > 0) {
        return 0;
    }
    if (qos == 1 && packetId == 0) {
        return 0;
    }
    uint32_t remaining = static_cast<uint32_t>(2 + topicLen);
    if (qos > 0) remaining += 2;
    remaining += static_cast<uint32_t>(payloadLen);

    uint8_t rl[4];
    const size_t rlLen = encodeRemainingLength(remaining, rl);
    if (rlLen == 0) {
        return 0;
    }
    const size_t total = 1 + rlLen + remaining;
    if (total > cap) {
        return 0;
    }

    size_t o = 0;
    out[o++] = static_cast<uint8_t>(0x30 | ((qos & 0x03) << 1) |
                                    (retain ? 0x01 : 0x00));
    memcpy(out + o, rl, rlLen);
    o += rlLen;
    writeString(out + o, topic, topicLen);
    o += 2 + topicLen;
    if (qos > 0) {
        writeU16(out + o, packetId);
        o += 2;
    }
    if (payloadLen > 0) {
        memcpy(out + o, payload, payloadLen);
        o += payloadLen;
    }
    return o;
}

size_t buildPuback(uint8_t* out, size_t cap, uint16_t packetId) {
    if (out == nullptr || cap < 4) {
        return 0;
    }
    out[0] = 0x40;
    out[1] = 0x02;
    writeU16(out + 2, packetId);
    return 4;
}

size_t buildSubscribe(uint8_t* out, size_t cap, uint16_t packetId,
                      const char* topic, uint8_t qos) {
    if (out == nullptr || topic == nullptr || packetId == 0 || qos > 1) {
        return 0;
    }
    const size_t topicLen = strlen(topic);
    if (topicLen == 0 || topicLen > 65535) {
        return 0;
    }
    const uint32_t remaining = static_cast<uint32_t>(2 + 2 + topicLen + 1);
    uint8_t rl[4];
    const size_t rlLen = encodeRemainingLength(remaining, rl);
    if (rlLen == 0) {
        return 0;
    }
    const size_t total = 1 + rlLen + remaining;
    if (total > cap) {
        return 0;
    }
    size_t o = 0;
    out[o++] = 0x82;
    memcpy(out + o, rl, rlLen);
    o += rlLen;
    writeU16(out + o, packetId);
    o += 2;
    writeString(out + o, topic, topicLen);
    o += 2 + topicLen;
    out[o++] = qos;
    return o;
}

size_t buildPingreq(uint8_t* out, size_t cap) {
    if (out == nullptr || cap < 2) {
        return 0;
    }
    out[0] = 0xC0;
    out[1] = 0x00;
    return 2;
}

size_t buildDisconnect(uint8_t* out, size_t cap) {
    if (out == nullptr || cap < 2) {
        return 0;
    }
    out[0] = 0xE0;
    out[1] = 0x00;
    return 2;
}

bool parsePublish(const uint8_t* packet, size_t len, PublishView* out) {
    if (packet == nullptr || out == nullptr) {
        return false;
    }
    FixedHeader h;
    if (!parseFixedHeader(packet, len, &h) || h.type != kTypePublish) {
        return false;
    }
    if (h.headerSize + h.remainingLength > len) {
        return false;
    }
    const uint8_t* p = packet + h.headerSize;
    const size_t rem = h.remainingLength;
    if (rem < 2) {
        return false;
    }
    const uint16_t topicLen = readU16(p);
    if (static_cast<size_t>(topicLen) + 2 > rem) {
        return false;
    }
    size_t pos = 2u + topicLen;
    const uint8_t qos = static_cast<uint8_t>((h.flags >> 1) & 0x03);
    if (qos == 3) {
        return false;
    }
    uint16_t packetId = 0;
    if (qos > 0) {
        if (pos + 2 > rem) {
            return false;
        }
        packetId = readU16(p + pos);
        pos += 2;
    }
    out->topic = reinterpret_cast<const char*>(p + 2);
    out->topicLen = topicLen;
    out->payload = p + pos;
    out->payloadLen = rem - pos;
    out->qos = qos;
    out->retain = (h.flags & 0x01) != 0;
    out->dup = (h.flags & 0x08) != 0;
    out->packetId = packetId;
    return true;
}

bool parseConnAck(const uint8_t* packet, size_t len, uint8_t* returnCode) {
    if (packet == nullptr || returnCode == nullptr) {
        return false;
    }
    FixedHeader h;
    if (!parseFixedHeader(packet, len, &h) || h.type != kTypeConnAck) {
        return false;
    }
    if (h.remainingLength != 2 || h.headerSize + 2 > len) {
        return false;
    }
    const uint8_t ackFlags = packet[h.headerSize];
    if ((ackFlags & 0xFE) != 0) {
        return false;  // reserved bits must be zero
    }
    *returnCode = packet[h.headerSize + 1];
    return true;
}

bool parsePubAck(const uint8_t* packet, size_t len, uint16_t* packetId) {
    if (packet == nullptr || packetId == nullptr) {
        return false;
    }
    FixedHeader h;
    if (!parseFixedHeader(packet, len, &h) || h.type != kTypePubAck) {
        return false;
    }
    if (h.remainingLength != 2 || h.headerSize + 2 > len) {
        return false;
    }
    *packetId = readU16(packet + h.headerSize);
    return true;
}

}  // namespace mqtt
}  // namespace conflict_voice

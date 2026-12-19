#ifdef ARDUINO

#include "features/node_link/mqtt_node.h"

#include <string.h>

namespace conflict_voice {
namespace {

void copyStr(char* dst, size_t cap, const char* src) {
    if (dst == nullptr || cap == 0) {
        return;
    }
    if (src == nullptr) {
        dst[0] = '\0';
        return;
    }
    size_t n = strlen(src);
    if (n >= cap) {
        n = cap - 1;
    }
    memcpy(dst, src, n);
    dst[n] = '\0';
}

}  // namespace

bool MqttNode::begin(const MqttNodeConfig& cfg) {
    if (cfg.wifiSsid == nullptr || cfg.wifiPass == nullptr ||
        cfg.host == nullptr || cfg.pairId == nullptr || cfg.slot == nullptr ||
        cfg.clientId == nullptr) {
        return false;
    }
    if (strlen(cfg.wifiSsid) >= sizeof(wifiSsid_) ||
        strlen(cfg.wifiPass) >= sizeof(wifiPass_) ||
        strlen(cfg.host) >= sizeof(host_) ||
        strlen(cfg.clientId) >= sizeof(clientId_)) {
        return false;
    }
    copyStr(pairId_, sizeof(pairId_), cfg.pairId);
    copyStr(slot_, sizeof(slot_), cfg.slot);
    copyStr(clientId_, sizeof(clientId_), cfg.clientId);
    copyStr(host_, sizeof(host_), cfg.host);
    copyStr(wifiSsid_, sizeof(wifiSsid_), cfg.wifiSsid);
    copyStr(wifiPass_, sizeof(wifiPass_), cfg.wifiPass);

    if (!contract::buildTopic(eventTopic_, sizeof(eventTopic_), pairId_, slot_,
                              contract::TopicKind::Event) ||
        !contract::buildTopic(cmdTopic_, sizeof(cmdTopic_), pairId_, slot_,
                              contract::TopicKind::Cmd) ||
        !contract::buildTopic(stateTopic_, sizeof(stateTopic_), pairId_, slot_,
                              contract::TopicKind::State)) {
        return false;
    }

    cfg_ = cfg;
    cfg_.host = host_;
    cfg_.pairId = pairId_;
    cfg_.slot = slot_;
    cfg_.clientId = clientId_;
    if (cfg_.port == 0) cfg_.port = 1883;
    if (cfg_.keepAliveSec == 0) cfg_.keepAliveSec = 20;

    WiFi.mode(WIFI_STA);
    WiFi.begin(wifiSsid_, wifiPass_);
    started_ = true;
    lastWifiReconnectMs_ = millis();
    return true;
}

void MqttNode::setCmdCallback(CmdCallback cb, void* ctx) {
    cmdCb_ = cb;
    cmdCtx_ = ctx;
}

uint16_t MqttNode::nextPacketId() {
    ++nextPacketId_;
    if (nextPacketId_ == 0) {
        nextPacketId_ = 1;
    }
    return nextPacketId_;
}

void MqttNode::sendPacket(const uint8_t* data, size_t len) {
    if (!tcp_.connected() || data == nullptr || len == 0) {
        return;
    }
    const size_t written = tcp_.write(data, len);
    if (written != len) {
        tcp_.stop();
        mqttConnected_ = false;
        rxLen_ = 0;
    }
}

bool MqttNode::publishRaw(const char* topic, const uint8_t* payload,
                          size_t len, bool retain) {
    const uint16_t pid = nextPacketId();
    const size_t n =
        mqtt::buildPublish(tx_, sizeof(tx_), topic, payload, len, 1, retain, pid);
    if (n == 0) {
        return false;
    }
    return sendPacket(tx_, n), tcp_.connected();
}

bool MqttNode::publishState() {
    char state[64];
    if (!contract::buildStatePayload(state, sizeof(state), true, breathing_)) {
        return false;
    }
    return publishRaw(stateTopic_, reinterpret_cast<const uint8_t*>(state),
                      strlen(state), true);
}

bool MqttNode::setBreathing(bool active) {
    breathing_ = active;
    if (!started_ || !mqttConnected_ || !tcp_.connected()) {
        return false;  // not queued; connect will publish the current flag
    }
    return publishState();
}

bool MqttNode::connectMqtt() {
    rxLen_ = 0;
    if (!tcp_.connect(host_, cfg_.port)) {
        return false;
    }
    tcp_.setNoDelay(true);

    const char* lwtMessage = "{\"status\":\"offline\",\"breathing\":false}";
    const size_t cn = mqtt::buildConnect(tx_, sizeof(tx_), clientId_, stateTopic_,
                                         lwtMessage, cfg_.keepAliveSec, true, 1,
                                         true);
    if (cn == 0) {
        tcp_.stop();
        return false;
    }
    sendPacket(tx_, cn);

    // Wait for CONNACK (bounded 1.5 s).
    uint8_t resp[8];
    size_t respLen = 0;
    uint8_t returnCode = 1;
    bool haveConnAck = false;
    bool parseFailed = false;
    const uint32_t start = millis();
    while (millis() - start < 1500) {
        while (tcp_.available() > 0 && respLen < sizeof(resp) && !haveConnAck) {
            const int b = tcp_.read();
            if (b < 0) {
                break;
            }
            resp[respLen++] = static_cast<uint8_t>(b);
            if (respLen >= 4) {
                if (mqtt::parseConnAck(resp, respLen, &returnCode)) {
                    haveConnAck = true;
                } else if (respLen >= 4) {
                    parseFailed = true;
                }
            }
        }
        if (haveConnAck || parseFailed) {
            break;
        }
        delay(5);
    }
    if (!haveConnAck || returnCode != 0 || parseFailed) {
        tcp_.stop();
        return false;
    }

    mqttConnected_ = true;
    lastPingMs_ = millis();

    if (!publishState()) {
        return false;
    }

    const uint16_t subId = nextPacketId();
    const size_t sn =
        mqtt::buildSubscribe(tx_, sizeof(tx_), subId, cmdTopic_, 1);
    if (sn > 0) {
        sendPacket(tx_, sn);
    }
    return true;
}

void MqttNode::loop() {
    if (!started_) {
        return;
    }
    const uint32_t now = millis();
    if (WiFi.status() != WL_CONNECTED) {
        if (mqttConnected_) {
            tcp_.stop();
            mqttConnected_ = false;
            rxLen_ = 0;
        }
        if (now - lastWifiReconnectMs_ >= 5000) {
            lastWifiReconnectMs_ = now;
            WiFi.reconnect();
        }
        return;
    }

    if (!tcp_.connected()) {
        if (mqttConnected_) {
            mqttConnected_ = false;
            rxLen_ = 0;
        }
        if (now - lastReconnectAttemptMs_ >= 3000) {
            lastReconnectAttemptMs_ = now;
            connectMqtt();
        }
        return;
    }

    pollIncoming();
    if (!tcp_.connected()) {
        mqttConnected_ = false;
        rxLen_ = 0;
        return;
    }

    if (now - lastPingMs_ >= static_cast<uint32_t>(cfg_.keepAliveSec) * 500u) {
        uint8_t pkt[2];
        const size_t n = mqtt::buildPingreq(pkt, sizeof(pkt));
        if (n > 0) {
            sendPacket(pkt, n);
        }
        lastPingMs_ = now;
    }
}

bool MqttNode::publishEvent(const char* eventId, const char* payload) {
    if (!started_ || eventId == nullptr || payload == nullptr) {
        return false;
    }
    const size_t len = strlen(payload);
    if (len == 0 || len > OfflineEventQueue::kMaxPayload) {
        return false;
    }
    if (!dedup_.accept(eventId)) {
        return false;  // duplicate eventId
    }
    if (!mqttConnected_ || !tcp_.connected()) {
        return false;  // dropped while offline: never queue a delayed event
    }
    return publishRaw(eventTopic_, reinterpret_cast<const uint8_t*>(payload),
                      len, false);
}

void MqttNode::pollIncoming() {
    while (tcp_.available() > 0) {
        if (rxLen_ >= sizeof(rx_)) {
            tcp_.stop();
            mqttConnected_ = false;
            rxLen_ = 0;
            return;
        }
        const int avail = tcp_.available();
        const size_t room = sizeof(rx_) - rxLen_;
        const size_t want = (static_cast<size_t>(avail) < room)
                                ? static_cast<size_t>(avail)
                                : room;
        const int got = tcp_.read(rx_ + rxLen_, want);
        if (got <= 0) {
            break;
        }
        rxLen_ += static_cast<size_t>(got);
    }

    while (rxLen_ > 0) {
        mqtt::FixedHeader h;
        if (!mqtt::parseFixedHeader(rx_, rxLen_, &h)) {
            if (rxLen_ >= 5) {  // malformed remaining length: drop connection
                tcp_.stop();
                mqttConnected_ = false;
                rxLen_ = 0;
            }
            return;
        }
        const size_t total = h.headerSize + h.remainingLength;
        if (total > sizeof(rx_)) {
            tcp_.stop();
            mqttConnected_ = false;
            rxLen_ = 0;
            return;
        }
        if (rxLen_ < total) {
            return;  // wait for the rest of the packet
        }
        handlePacket(rx_, total, h);
        if (!tcp_.connected()) {
            rxLen_ = 0;
            return;
        }
        memmove(rx_, rx_ + total, rxLen_ - total);
        rxLen_ -= total;
    }
}

void MqttNode::handlePacket(const uint8_t* packet, size_t len,
                            const mqtt::FixedHeader& h) {
    if (h.type == mqtt::kTypePublish) {
        mqtt::PublishView view;
        if (!mqtt::parsePublish(packet, len, &view)) {
            return;
        }
        const size_t cmdLen = strlen(cmdTopic_);
        if (view.topicLen == cmdLen &&
            memcmp(view.topic, cmdTopic_, cmdLen) == 0) {
            if (view.payloadLen <= 256) {
                char json[257];
                memcpy(json, view.payload, view.payloadLen);
                json[view.payloadLen] = '\0';
                contract::CmdMessage cmd;
                if (contract::parseCmdPayload(json, view.payloadLen, &cmd) &&
                    cmdCb_ != nullptr) {
                    cmdCb_(cmd.kind, cmd.active, cmdCtx_);
                }
            }
        }
        if (view.qos == 1 && view.packetId != 0) {
            uint8_t ack[4];
            const size_t an = mqtt::buildPuback(ack, sizeof(ack), view.packetId);
            if (an > 0) {
                sendPacket(ack, an);
            }
        }
    } else if (h.type == mqtt::kTypePubAck) {
        uint16_t pid = 0;
        mqtt::parsePubAck(packet, len, &pid);
        (void)pid;  // v1: acknowledged; retransmission not tracked
    }
}

}  // namespace conflict_voice

#endif  // ARDUINO

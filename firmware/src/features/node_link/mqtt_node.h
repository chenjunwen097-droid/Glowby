#ifndef CONFLICT_VOICE_MQTT_NODE_H
#define CONFLICT_VOICE_MQTT_NODE_H

#ifdef ARDUINO

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClient.h>

#include "features/node_link/contract.h"
#include "features/node_link/event_buffer.h"
#include "features/node_link/mqtt_codec.h"

namespace conflict_voice {

struct MqttNodeConfig {
    const char* wifiSsid = nullptr;
    const char* wifiPass = nullptr;
    const char* host = nullptr;
    uint16_t port = 1883;
    const char* pairId = nullptr;
    const char* slot = nullptr;
    const char* clientId = nullptr;
    uint16_t keepAliveSec = 20;
};

// Minimal handwritten MQTT 3.1.1 client on top of WiFiClient: CONNECT with
// retained QoS1 LWT offline, retained online state, QoS1 event PUBLISH,
// SUBSCRIBE to the cmd topic, PINGREQ keepalive. Events are published only
// while connected and are never queued offline (a stale event must not trigger
// late recording on the phone).
class MqttNode {
public:
    using CmdCallback = void (*)(contract::CmdKind kind, bool active, void* ctx);

    bool begin(const MqttNodeConfig& cfg);
    void loop();

    // Deduplicates by eventId, then publishes QoS1 (non-retained). While
    // disconnected the event is dropped (never queued). Returns true only when
    // the packet was written on a connected link.
    bool publishEvent(const char* eventId, const char* payload);

    void setCmdCallback(CmdCallback cb, void* ctx);

    // Updates the retained online state's `breathing` flag and, when connected,
    // republishes the retained state immediately (QoS1, retained). While
    // disconnected the flag is kept for the next CONNECT's online publish; the
    // LWT always reports {"status":"offline","breathing":false}. Returns true
    // only when the packet was published on a connected link.
    bool setBreathing(bool active);
    bool breathing() const { return breathing_; }
    bool connected() const { return mqttConnected_; }
    const EventDedup& dedup() const { return dedup_; }

private:
    bool connectMqtt();
    uint16_t nextPacketId();
    bool publishRaw(const char* topic, const uint8_t* payload, size_t len,
                    bool retain);
    void sendPacket(const uint8_t* data, size_t len);
    bool publishState();
    void pollIncoming();
    void handlePacket(const uint8_t* packet, size_t len,
                      const mqtt::FixedHeader& h);

    MqttNodeConfig cfg_;
    WiFiClient tcp_;
    bool started_ = false;
    bool mqttConnected_ = false;
    uint32_t lastReconnectAttemptMs_ = 0;
    uint32_t lastWifiReconnectMs_ = 0;
    uint32_t lastPingMs_ = 0;
    uint16_t nextPacketId_ = 1;
    uint8_t rx_[768] = {};
    size_t rxLen_ = 0;
    bool breathing_ = false;
    CmdCallback cmdCb_ = nullptr;
    void* cmdCtx_ = nullptr;
    char cmdTopic_[128] = {};
    char stateTopic_[128] = {};
    char eventTopic_[128] = {};
    char pairId_[40] = {};
    char slot_[4] = {};
    char clientId_[64] = {};
    char host_[64] = {};
    char wifiSsid_[64] = {};
    char wifiPass_[64] = {};
    EventDedup dedup_;
    uint8_t tx_[768] = {};
};

}  // namespace conflict_voice

#endif  // ARDUINO

#endif  // CONFLICT_VOICE_MQTT_NODE_H

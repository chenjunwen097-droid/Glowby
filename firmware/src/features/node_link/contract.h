#ifndef CONFLICT_VOICE_CONTRACT_H
#define CONFLICT_VOICE_CONTRACT_H

#include <stddef.h>
#include <stdint.h>

namespace conflict_voice {
namespace contract {

constexpr size_t kMaxPairLen = 32;
constexpr size_t kMaxEventIdLen = 64;
constexpr size_t kMaxPayloadLen = 256;

enum class TopicKind { Event, Cmd, State };

const char* topicKindName(TopicKind kind);

bool isValidPair(const char* pair);
bool isValidSlot(const char* slot);  // exactly "A" or "B"
bool isValidEventId(const char* id);

// Builds pet/{pair}/{slot}/conflict/{event|cmd|state}. Returns false on
// invalid identifiers or insufficient buffer.
bool buildTopic(char* out, size_t cap, const char* pair, const char* slot,
                TopicKind kind);

// cv-{pair}-{slot}-{timestamp}-{sequence}, max 64 chars.
bool buildEventId(char* out, size_t cap, const char* pair, const char* slot,
                  uint64_t timestamp, uint32_t sequence);

struct EventMessage {
    char eventId[kMaxEventIdLen + 1] = {};
    char pairId[kMaxPairLen + 1] = {};
    char slot[3] = {};  // "A" or "B" plus NUL
    uint64_t timestamp = 0;
    uint32_t durationMs = 0;
    float confidence = 0.0f;
};

constexpr const char* kStageDetected = "detected";

// Metadata-only JSON event payload. Rejects invalid identifiers, out-of-range
// confidence, or unknown stage; never emits audio fields.
bool buildEventPayload(char* out, size_t cap, const EventMessage& msg);

// {"status":"online","breathing":true|false} or
// {"status":"offline","breathing":false}. Offline always reports breathing false.
bool buildStatePayload(char* out, size_t cap, bool online, bool breathing);

enum class CmdKind { Recording, Breathing };

struct CmdMessage {
    CmdKind kind = CmdKind::Recording;
    bool active = false;
};

// Parses {"cmd":"recording"|"breathing","active":<bool>} (whitespace and key
// order tolerated, unknown/missing/duplicate keys, non-boolean active, unknown
// cmd and trailing garbage rejected).
bool parseCmdPayload(const char* json, size_t len, CmdMessage* out);

}  // namespace contract
}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_CONTRACT_H

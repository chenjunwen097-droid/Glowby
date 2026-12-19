#include "features/node_link/contract.h"

#include <stdarg.h>
#include <stdio.h>
#include <string.h>

namespace conflict_voice {
namespace contract {
namespace {

bool isSafeTokenChar(char c, bool allowDot) {
    const unsigned char u = static_cast<unsigned char>(c);
    if ((u >= 'a' && u <= 'z') || (u >= 'A' && u <= 'Z') ||
        (u >= '0' && u <= '9') || u == '_' || u == '-') {
        return true;
    }
    return allowDot && u == '.';
}

bool isValidToken(const char* s, size_t maxLen, bool allowDot) {
    if (s == nullptr) {
        return false;
    }
    size_t len = 0;
    while (s[len] != '\0') {
        if (len >= maxLen || !isSafeTokenChar(s[len], allowDot)) {
            return false;
        }
        ++len;
    }
    return len > 0;
}

// Portable unsigned 64-bit decimal formatting (avoids %llu differences
// between newlib and MinGW CRT format checkers).
void u64ToDec(uint64_t value, char* out, size_t cap) {
    if (out == nullptr || cap == 0) {
        return;
    }
    char tmp[24];
    size_t n = 0;
    do {
        tmp[n++] = static_cast<char>('0' + (value % 10u));
        value /= 10u;
    } while (value > 0 && n < sizeof(tmp));
    size_t o = 0;
    while (n > 0 && o + 1 < cap) {
        out[o++] = tmp[--n];
    }
    out[o] = '\0';
}

int appendf(char* out, size_t cap, size_t used, const char* fmt, ...) {
    if (used >= cap) {
        return -1;
    }
    va_list args;
    va_start(args, fmt);
    const int n = vsnprintf(out + used, cap - used, fmt, args);
    va_end(args);
    if (n < 0 || static_cast<size_t>(n) >= cap - used) {
        return -1;
    }
    return n;
}

void skipWs(const char* s, size_t len, size_t* i) {
    while (*i < len &&
           (s[*i] == ' ' || s[*i] == '\t' || s[*i] == '\n' || s[*i] == '\r')) {
        ++(*i);
    }
}

// Parses a simple JSON string without escapes into `out`.
bool parsePlainString(const char* s, size_t len, size_t* i, char* out,
                      size_t outCap) {
    if (*i >= len || s[*i] != '"') {
        return false;
    }
    ++(*i);
    size_t n = 0;
    while (*i < len) {
        const char c = s[*i];
        if (c == '"') {
            ++(*i);
            if (outCap == 0) {
                return false;
            }
            if (n >= outCap) {
                return false;
            }
            out[n] = '\0';
            return true;
        }
        if (c == '\\' || static_cast<unsigned char>(c) < 0x20) {
            return false;
        }
        if (n + 1 >= outCap) {
            return false;
        }
        out[n++] = c;
        ++(*i);
    }
    return false;
}

}  // namespace

const char* topicKindName(TopicKind kind) {
    switch (kind) {
        case TopicKind::Event:
            return "event";
        case TopicKind::Cmd:
            return "cmd";
        case TopicKind::State:
            return "state";
    }
    return "";
}

bool isValidPair(const char* pair) {
    return isValidToken(pair, kMaxPairLen, false);
}

bool isValidSlot(const char* slot) {
    return slot != nullptr && (strcmp(slot, "A") == 0 || strcmp(slot, "B") == 0);
}

bool isValidEventId(const char* id) {
    return isValidToken(id, kMaxEventIdLen, true);
}

bool buildTopic(char* out, size_t cap, const char* pair, const char* slot,
                TopicKind kind) {
    if (out == nullptr || cap == 0 || !isValidPair(pair) || !isValidSlot(slot)) {
        return false;
    }
    const int n = snprintf(out, cap, "pet/%s/%s/conflict/%s", pair, slot,
                           topicKindName(kind));
    return n > 0 && static_cast<size_t>(n) < cap;
}

bool buildEventId(char* out, size_t cap, const char* pair, const char* slot,
                  uint64_t timestamp, uint32_t sequence) {
    if (out == nullptr || cap == 0 || !isValidPair(pair) || !isValidSlot(slot)) {
        return false;
    }
    char ts[24];
    u64ToDec(timestamp, ts, sizeof(ts));
    const int n = snprintf(out, cap, "cv-%s-%s-%s-%lu", pair, slot, ts,
                           static_cast<unsigned long>(sequence));
    if (n <= 0 || static_cast<size_t>(n) >= cap ||
        static_cast<size_t>(n) > kMaxEventIdLen) {
        out[0] = '\0';
        return false;
    }
    return isValidEventId(out);
}

bool buildEventPayload(char* out, size_t cap, const EventMessage& msg) {
    if (out == nullptr || cap == 0) {
        return false;
    }
    const char* stage = kStageDetected;
    if (!isValidEventId(msg.eventId) || !isValidPair(msg.pairId) ||
        !isValidSlot(msg.slot) || !(msg.confidence >= 0.0f && msg.confidence <= 1.0f)) {
        return false;
    }
    char ts[24];
    u64ToDec(msg.timestamp, ts, sizeof(ts));
    int used = appendf(out, cap, 0,
                       "{\"eventId\":\"%s\",\"pairId\":\"%s\",\"slot\":\"%s\","
                       "\"timestamp\":%s,\"stage\":\"%s\",\"confidence\":%.3f,"
                       "\"durationMs\":%lu}",
                       msg.eventId, msg.pairId, msg.slot, ts, stage,
                       static_cast<double>(msg.confidence),
                       static_cast<unsigned long>(msg.durationMs));
    if (used < 0 || static_cast<size_t>(used) > kMaxPayloadLen) {
        if (cap > 0) out[0] = '\0';
        return false;
    }
    return true;
}

bool buildStatePayload(char* out, size_t cap, bool online, bool breathing) {
    if (out == nullptr || cap == 0) {
        return false;
    }
    const bool reportBreathing = online && breathing;
    const int n = snprintf(out, cap, "{\"status\":\"%s\",\"breathing\":%s}",
                           online ? "online" : "offline",
                           reportBreathing ? "true" : "false");
    return n > 0 && static_cast<size_t>(n) < cap;
}

bool parseCmdPayload(const char* json, size_t len, CmdMessage* out) {
    if (json == nullptr || len == 0 || out == nullptr) {
        return false;
    }
    size_t i = 0;
    skipWs(json, len, &i);
    if (i >= len || json[i] != '{') {
        return false;
    }
    ++i;
    skipWs(json, len, &i);
    if (i >= len || json[i] == '}') {
        return false;
    }

    bool haveCmd = false;
    bool haveActive = false;
    bool active = false;
    bool closed = false;
    char cmd[32] = {};

    while (i < len) {
        skipWs(json, len, &i);
        char key[16] = {};
        if (!parsePlainString(json, len, &i, key, sizeof(key))) {
            return false;
        }
        skipWs(json, len, &i);
        if (i >= len || json[i] != ':') {
            return false;
        }
        ++i;
        skipWs(json, len, &i);
        if (i >= len) {
            return false;
        }

        if (strcmp(key, "cmd") == 0) {
            if (haveCmd) {
                return false;
            }
            if (!parsePlainString(json, len, &i, cmd, sizeof(cmd))) {
                return false;
            }
            haveCmd = true;
        } else if (strcmp(key, "active") == 0) {
            if (haveActive) {
                return false;
            }
            if (i + 4 <= len && strncmp(json + i, "true", 4) == 0) {
                active = true;
                i += 4;
            } else if (i + 5 <= len && strncmp(json + i, "false", 5) == 0) {
                active = false;
                i += 5;
            } else {
                return false;
            }
            haveActive = true;
        } else {
            return false;  // unknown key rejected by schema
        }

        skipWs(json, len, &i);
        if (i >= len) {
            return false;
        }
        if (json[i] == ',') {
            ++i;
            continue;
        }
        if (json[i] == '}') {
            ++i;
            closed = true;
            break;
        }
        return false;
    }

    skipWs(json, len, &i);
    if (!closed || i != len) {
        return false;  // missing closing brace or trailing garbage
    }
    if (!haveCmd || !haveActive) {
        return false;
    }
    if (strcmp(cmd, "recording") == 0) {
        out->kind = CmdKind::Recording;
    } else if (strcmp(cmd, "breathing") == 0) {
        out->kind = CmdKind::Breathing;
    } else {
        return false;
    }
    out->active = active;
    return true;
}

}  // namespace contract
}  // namespace conflict_voice

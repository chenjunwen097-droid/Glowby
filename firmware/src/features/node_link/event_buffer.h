#ifndef CONFLICT_VOICE_EVENT_BUFFER_H
#define CONFLICT_VOICE_EVENT_BUFFER_H

#include <stddef.h>
#include <stdint.h>

namespace conflict_voice {

// Fixed-capacity recency set of eventIds. Rejects repeated ids; when full,
// the oldest accepted id is evicted (so a very old duplicate could re-enter;
// the 60 s episode cooldown is the primary guard).
class EventDedup {
public:
    static constexpr size_t kCapacity = 32;
    static constexpr size_t kMaxIdLen = 64;

    // Returns true and records the id when it is valid and not a duplicate.
    bool accept(const char* eventId);
    bool contains(const char* eventId) const;
    void clear();
    size_t size() const { return count_; }

private:
    char ids_[kCapacity][kMaxIdLen + 1] = {};
    size_t head_ = 0;
    size_t count_ = 0;
};

// Fixed-capacity FIFO of event payloads. Reserved for future/V2 degraded
// events; the current direct-sentinel publish path never queues events offline
// (a stale event must not trigger late recording on the phone). Capped at 32
// payloads; on overflow the oldest payload is dropped.
class OfflineEventQueue {
public:
    static constexpr size_t kCapacity = 32;
    static constexpr size_t kMaxPayload = 256;

    bool push(const char* payload);
    bool peek(char* out, size_t cap) const;
    bool pop(char* out, size_t cap);
    void pop();
    bool empty() const { return count_ == 0; }
    size_t size() const { return count_; }
    uint32_t droppedCount() const { return dropped_; }
    void clear();

private:
    char items_[kCapacity][kMaxPayload + 1] = {};
    size_t head_ = 0;
    size_t count_ = 0;
    uint32_t dropped_ = 0;
};

}  // namespace conflict_voice

#endif  // CONFLICT_VOICE_EVENT_BUFFER_H

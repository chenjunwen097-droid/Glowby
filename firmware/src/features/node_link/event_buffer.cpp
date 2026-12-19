#include "features/node_link/event_buffer.h"

#include <string.h>

namespace conflict_voice {

// --- EventDedup ----------------------------------------------------------

bool EventDedup::contains(const char* eventId) const {
    if (eventId == nullptr) {
        return false;
    }
    for (size_t i = 0; i < count_; ++i) {
        const size_t idx = (head_ + i) % kCapacity;
        if (strcmp(ids_[idx], eventId) == 0) {
            return true;
        }
    }
    return false;
}

bool EventDedup::accept(const char* eventId) {
    if (eventId == nullptr) {
        return false;
    }
    const size_t len = strlen(eventId);
    if (len == 0 || len > kMaxIdLen) {
        return false;
    }
    if (contains(eventId)) {
        return false;
    }
    if (count_ == kCapacity) {
        head_ = (head_ + 1) % kCapacity;  // drop oldest
        --count_;
    }
    const size_t idx = (head_ + count_) % kCapacity;
    memcpy(ids_[idx], eventId, len + 1);
    ++count_;
    return true;
}

void EventDedup::clear() {
    head_ = 0;
    count_ = 0;
}

// --- OfflineEventQueue ---------------------------------------------------

bool OfflineEventQueue::push(const char* payload) {
    if (payload == nullptr) {
        return false;
    }
    const size_t len = strlen(payload);
    if (len == 0 || len > kMaxPayload) {
        return false;
    }
    if (count_ == kCapacity) {
        head_ = (head_ + 1) % kCapacity;  // drop oldest
        --count_;
        ++dropped_;
    }
    const size_t idx = (head_ + count_) % kCapacity;
    memcpy(items_[idx], payload, len + 1);
    ++count_;
    return true;
}

bool OfflineEventQueue::peek(char* out, size_t cap) const {
    if (count_ == 0 || out == nullptr || cap == 0) {
        return false;
    }
    const size_t len = strlen(items_[head_]);
    if (len + 1 > cap) {
        return false;
    }
    memcpy(out, items_[head_], len + 1);
    return true;
}

bool OfflineEventQueue::pop(char* out, size_t cap) {
    if (!peek(out, cap)) {
        return false;
    }
    pop();
    return true;
}

void OfflineEventQueue::pop() {
    if (count_ == 0) {
        return;
    }
    head_ = (head_ + 1) % kCapacity;
    --count_;
}

void OfflineEventQueue::clear() {
    head_ = 0;
    count_ = 0;
    dropped_ = 0;
}

}  // namespace conflict_voice

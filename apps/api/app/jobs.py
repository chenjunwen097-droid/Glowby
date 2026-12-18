from __future__ import annotations

import hashlib

DEFAULT_SHARD_SLOTS = 24


def compute_shard_slot(entity_id: str, total_slots: int = DEFAULT_SHARD_SLOTS) -> int:
    """Assign a user or couple ID deterministically to one of 24 hourly shards."""
    if total_slots <= 1:
        return 0
    digest = hashlib.sha256(entity_id.encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") % total_slots


def main() -> None:
    """CLI entrypoint for hourly consolidation, 30d purge, and 90d trace retention."""
    # TODO(M2): Wire database session and run staggered consolidation + retention cleanup
    print("TimeMate jobs runner ready")


if __name__ == "__main__":
    main()

"""Optional MQTT bridge between TimeMate and the conflict-voice ESP32 node.

Why this module exists
----------------------
The mobile app talks to the backend over REST/WS. The ESP32 ``conflict-voice``
firmware (``firmware/``) talks MQTT on ``pet/{pair}/{slot}/conflict/...``.
This module is the single place where the two meet, following the same design
constraints as the reference ``doll_light/mqtt_bridge.py``:

* **Declared dependency, lazy import.** ``paho-mqtt`` is a declared project
  dependency (so the production image always contains it) but is imported
  lazily only when the bridge is enabled; disabled (the default) runs and
  tests exactly as before, with no broker needed.
* **Pure mapping.** Topic/payload construction and validation are small pure
  functions so they can be unit-tested without a broker.
* **Fail-open, but honest.** A broker publish error is logged and swallowed —
  losing a command must never fail a REST call that already committed to the
  database — but the bridge then reports itself degraded and returns an
  empty ``published`` list instead of claiming delivery.
* **Metadata only.** Conflict events carry identifiers, a timestamp, a
  confidence and a duration. Audio, PCM and transcripts are rejected on the
  way in and never stored (ADR-0003 / ADR-0005).
* **A/B slots.** The firmware identifies a node by ``CONFLICT_SLOT`` (A or B).
  The backend maps a user to its slot through ``doll_bindings``; ``resolve_slot``
  is the one place that interprets the binding label.

Topic layout (matches ``firmware/src/features/node_link/contract.cpp``)::

    pet/{pair_id}/{slot}/conflict/event   device -> backend (QoS1, not retained)
    pet/{pair_id}/{slot}/conflict/cmd     backend -> device (QoS1, not retained)
    pet/{pair_id}/{slot}/conflict/state   device -> backend (QoS1, retained)
"""

from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass
from typing import Any, Callable, Protocol

logger = logging.getLogger(__name__)

# Commands the firmware's parseCmdPayload() accepts today.
CMD_BREATHING = "breathing"
CMD_RECORDING = "recording"
VALID_CMDS = (CMD_BREATHING, CMD_RECORDING)

TOPIC_KINDS = ("event", "cmd", "state")

# Metadata-only whitelist for conflict events. Anything else — especially
# audio / pcm / transcript / media — is rejected.
EVENT_FIELDS = ("eventId", "pairId", "slot", "timestamp", "stage", "confidence", "durationMs")
STATE_FIELDS = ("status", "breathing")


class MqttPublisher(Protocol):
    """Minimal surface the bridge needs; paho's client satisfies it."""

    def publish(
        self,
        topic: str,
        payload: str,
        *,
        qos: int = 1,
        retain: bool = False,
    ) -> Any: ...


class NullPublisher:
    """Discard everything. Used when the bridge is disabled."""

    def publish(
        self,
        topic: str,
        payload: str,
        *,
        qos: int = 1,
        retain: bool = False,
    ) -> None:
        return None


@dataclass(frozen=True)
class DollMqttSettings:
    """Values needed to build a bridge. Populated from env (TIMEMATE_DOLL_MQTT_*)."""

    enabled: bool = False
    host: str = ""
    port: int = 1883
    pair_id: str = ""
    username: str | None = None
    password: str | None = None
    tls_enabled: bool = False
    ca_file: str | None = None
    client_id: str = "timemate-api-doll"
    keepalive: int = 60


def resolve_slot(device_label: str | None) -> str | None:
    """Map a binding's label onto the firmware's A/B slot.

    Accepts the common spellings a user might type in the binding screen
    (``A``/``B``, ``doll-a``/``doll-b``, ``玩偶A``). Returns ``None`` when the
    label is absent or ambiguous — an unresolvable node is simply not driven,
    which is safer than guessing and driving the wrong person's device.
    """
    if not device_label:
        return None
    label = device_label.strip().lower()
    if label in ("a", "doll-a", "doll_a", "dolla", "node-a", "conflict-node-a", "玩偶a", "玩偶 a"):
        return "A"
    if label in ("b", "doll-b", "doll_b", "dollb", "node-b", "conflict-node-b", "玩偶b", "玩偶 b"):
        return "B"
    return None


def conflict_topic(pair_id: str, slot: str, kind: str) -> str:
    if kind not in TOPIC_KINDS:
        raise ValueError(f"unknown conflict topic kind: {kind}")
    return f"pet/{pair_id}/{slot}/conflict/{kind}"


def parse_conflict_topic(topic: str) -> tuple[str, str, str] | None:
    """``pet/{pair}/{slot}/conflict/{kind}`` -> ``(pair, slot, kind)`` or None."""
    parts = topic.split("/")
    if len(parts) != 5 or parts[0] != "pet" or parts[3] != "conflict":
        return None
    pair_id, slot, kind = parts[1], parts[2], parts[4]
    if not pair_id or slot not in ("A", "B") or kind not in TOPIC_KINDS:
        return None
    return pair_id, slot, kind


def cmd_payload(cmd: str, active: bool) -> str:
    """``{"cmd":"breathing"|"recording","active":<bool>}`` matching the firmware parser."""
    if cmd not in VALID_CMDS:
        raise ValueError(f"unknown cmd: {cmd}")
    if not isinstance(active, bool):
        raise ValueError("active must be a bool")
    return json.dumps({"cmd": cmd, "active": active}, separators=(",", ":"))


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def validate_event_payload(payload: Any) -> dict:
    """Validate a conflict event against the metadata-only schema.

    Raises ``ValueError`` on unknown keys (audio/pcm/transcript/media), missing
    fields, wrong types or out-of-range values. Returns the payload unchanged.
    """
    if not isinstance(payload, dict):
        raise ValueError("event payload must be an object")
    keys = set(payload)
    if keys != set(EVENT_FIELDS):
        extra = sorted(keys - set(EVENT_FIELDS))
        missing = sorted(set(EVENT_FIELDS) - keys)
        raise ValueError(f"event keys mismatch (extra={extra}, missing={missing})")
    for field in ("eventId", "pairId"):
        value = payload[field]
        if not isinstance(value, str) or not 1 <= len(value) <= (64 if field == "eventId" else 32):
            raise ValueError(f"invalid {field}")
    if payload["slot"] not in ("A", "B"):
        raise ValueError("invalid slot")
    if payload["stage"] != "detected":
        raise ValueError("invalid stage")
    if not _is_int(payload["timestamp"]) or payload["timestamp"] < 0:
        raise ValueError("invalid timestamp")
    if not _is_int(payload["durationMs"]) or payload["durationMs"] < 0:
        raise ValueError("invalid durationMs")
    confidence = payload["confidence"]
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float)):
        raise ValueError("invalid confidence")
    if not 0 <= float(confidence) <= 1:
        raise ValueError("confidence out of range")
    return payload


def validate_state_payload(payload: Any) -> dict:
    """Validate the retained device state ``{"status","breathing"}``."""
    if not isinstance(payload, dict):
        raise ValueError("state payload must be an object")
    if set(payload) != set(STATE_FIELDS):
        raise ValueError("state keys mismatch")
    if payload["status"] not in ("online", "offline"):
        raise ValueError("invalid status")
    if not isinstance(payload["breathing"], bool):
        raise ValueError("breathing must be a bool")
    if payload["status"] == "offline" and payload["breathing"]:
        raise ValueError("offline state must report breathing false")
    return payload


def _decode_json(payload: str | bytes) -> Any:
    if isinstance(payload, (bytes, bytearray)):
        payload = payload.decode("utf-8")
    return json.loads(payload)


def parse_event_payload(payload: str | bytes) -> dict:
    return validate_event_payload(_decode_json(payload))


def parse_state_payload(payload: str | bytes) -> dict:
    return validate_state_payload(_decode_json(payload))


EventSink = Callable[[str, str, dict], None]
StateSink = Callable[[str, str, dict], None]


class DollMqttBridge:
    """Publishes commands to the firmware and dispatches inbound events.

    One instance is shared process-wide. ``pair_id`` on each call is the
    couple id (``doll_bindings.couple_id``), matching the firmware's
    ``CONFLICT_PAIR_ID``.
    """

    def __init__(
        self,
        settings: DollMqttSettings,
        publisher: MqttPublisher | None = None,
        *,
        on_event: EventSink | None = None,
        on_state: StateSink | None = None,
    ):
        self.settings = settings
        self._publisher = publisher if publisher is not None else NullPublisher()
        self._on_event = on_event
        self._on_state = on_state
        # Set when the bridge is enabled but cannot actually publish (paho
        # missing, broker init failed, disconnected, publish rejected).
        # Callers surface this instead of a fake ``published`` list.
        self.degraded_reason: str | None = None

    @property
    def enabled(self) -> bool:
        return bool(self.settings.enabled and self.settings.host)

    @property
    def degraded(self) -> bool:
        if not self.enabled:
            return False
        return self.degraded_reason is not None or isinstance(
            self._publisher, NullPublisher)

    def degraded_fields(self) -> dict:
        """Response fields merged into doll command replies."""
        if not self.degraded:
            return {"degraded": False, "reason": None}
        return {"degraded": True,
                "reason": self.degraded_reason or "mqtt_publisher_unavailable"}

    def set_handlers(self, *, on_event: EventSink | None = None, on_state: StateSink | None = None) -> None:
        self._on_event = on_event
        self._on_state = on_state

    def publish_breathing(self, pair_id: str, slots: list[str], active: bool) -> list[str]:
        """Idempotent breathing-guidance toggle, sent to every bound slot."""
        return self._publish_cmd(pair_id, slots, CMD_BREATHING, active)

    def publish_recording(self, pair_id: str, slot: str, active: bool) -> list[str]:
        """Own-phone local recording flag: device suppresses new events while active."""
        return self._publish_cmd(pair_id, [slot], CMD_RECORDING, active)

    def _publish_cmd(self, pair_id: str, slots: list[str], cmd: str, active: bool) -> list[str]:
        if not self.enabled or not pair_id:
            return []
        published: list[str] = []
        payload = cmd_payload(cmd, active)
        for slot in slots:
            if slot not in ("A", "B"):
                continue
            topic = conflict_topic(pair_id, slot, "cmd")
            if self._safe_publish(topic, payload, retain=False):
                published.append(topic)
        return published

    def handle_message(self, topic: str, payload: str | bytes) -> bool:
        """Dispatch one inbound MQTT message. Returns True when handled."""
        parsed = parse_conflict_topic(topic)
        if parsed is None:
            return False
        pair_id, slot, kind = parsed
        try:
            if kind == "event":
                event = parse_event_payload(payload)
                if event["pairId"] != pair_id or event["slot"] != slot:
                    raise ValueError("event identifiers do not match topic")
                if self._on_event is not None:
                    self._on_event(pair_id, slot, event)
                return True
            if kind == "state":
                state = parse_state_payload(payload)
                if self._on_state is not None:
                    self._on_state(pair_id, slot, state)
                return True
        except Exception:  # noqa: BLE001 - a malformed device message must not crash the loop
            logger.warning("[doll-mqtt] rejected message on %s", topic, exc_info=True)
        return False

    def _safe_publish(self, topic: str, payload: str, *, retain: bool) -> bool:
        if isinstance(self._publisher, NullPublisher):
            # Enabled but no real publisher (paho missing / init failed):
            # never claim the command was published.
            if self.degraded_reason is None:
                self.degraded_reason = "mqtt_publisher_unavailable"
            return False
        is_connected = getattr(self._publisher, "is_connected", None)
        if callable(is_connected):
            try:
                connected = bool(is_connected())
            except Exception:  # noqa: BLE001 - treat probe failure as offline
                connected = False
            if not connected:
                self.degraded_reason = "mqtt_disconnected"
                logger.warning("[doll-mqtt] publish skipped, not connected: %s", topic)
                return False
        try:
            result = self._publisher.publish(topic, payload, qos=1, retain=retain)
        except Exception:  # noqa: BLE001 - fail-open by design, see module docstring
            logger.exception("[doll-mqtt] publish failed on %s", topic)
            self.degraded_reason = "mqtt_publish_failed"
            return False
        # paho returns an MQTTMessageInfo whose rc is non-zero when the
        # message was not queued (e.g. disconnected); fakes may return None.
        rc = getattr(result, "rc", 0)
        if rc:
            logger.warning("[doll-mqtt] publish rejected rc=%s on %s", rc, topic)
            self.degraded_reason = f"mqtt_publish_rc_{rc}"
            return False
        if self.degraded_reason is not None:
            # A successful publish proves the bridge recovered.
            self.degraded_reason = None
        return True


def create_paho_publisher(settings: DollMqttSettings, bridge: DollMqttBridge) -> MqttPublisher:
    """Build a paho client that publishes commands and feeds inbound messages.

    Imported lazily so paho stays an optional dependency.
    """
    import paho.mqtt.client as mqtt  # type: ignore[import-not-found]

    client = mqtt.Client(
        mqtt.CallbackAPIVersion.VERSION2,
        client_id=settings.client_id,
    )
    if settings.username:
        client.username_pw_set(settings.username, settings.password)
    if settings.tls_enabled:
        client.tls_set(ca_certs=settings.ca_file or None)

    def on_connect(client_, userdata, flags, reason_code, properties=None):
        if getattr(reason_code, "is_failure", False):
            logger.warning("[doll-mqtt] connect failed: %s", reason_code)
            return
        prefix = f"pet/{settings.pair_id}/+/conflict" if settings.pair_id else "pet/+/+/conflict"
        for kind in ("event", "state"):
            client_.subscribe(f"{prefix}/{kind}", qos=1)

    def on_message(client_, userdata, message):
        bridge.handle_message(message.topic, message.payload)

    client.on_connect = on_connect
    client.on_message = on_message
    client.connect_async(settings.host, settings.port, keepalive=settings.keepalive)
    client.loop_start()
    return client


def build_bridge(
    settings: DollMqttSettings,
    *,
    on_event: EventSink | None = None,
    on_state: StateSink | None = None,
) -> DollMqttBridge:
    """Factory used by app startup: disabled -> NullPublisher, no paho import."""
    bridge = DollMqttBridge(settings, on_event=on_event, on_state=on_state)
    if not bridge.enabled:
        return bridge
    try:
        publisher = create_paho_publisher(settings, bridge)
    except Exception as exc:  # noqa: BLE001 - a broken broker must not stop the API
        logger.exception("[doll-mqtt] broker init failed; bridge degrades to no-op")
        publisher = NullPublisher()
        bridge.degraded_reason = f"mqtt_init_failed:{type(exc).__name__}"
    bridge._publisher = publisher  # noqa: SLF001 - same module owns the field
    return bridge


def _env_int(source, key: str, default: int, low: int, high: int) -> int:
    """Parse an int env var without ever crashing app import.

    A typo in TIMEMATE_DOLL_MQTT_PORT/KEEPALIVE must degrade to the default
    (with a warning), not take the whole API down at startup.
    """
    raw = (source.get(key) or "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        logger.warning("[doll-mqtt] %s=%r is not an integer; using %s", key, raw, default)
        return default
    if not low <= value <= high:
        logger.warning("[doll-mqtt] %s=%s out of range %s-%s; using %s",
                       key, value, low, high, default)
        return default
    return value


def bridge_settings_from_env(env: dict[str, str] | None = None) -> DollMqttSettings:
    """Read TIMEMATE_DOLL_MQTT_* from the environment."""
    source = os.environ if env is None else env
    return DollMqttSettings(
        enabled=source.get("TIMEMATE_DOLL_MQTT_ENABLED", "0").strip() in ("1", "true", "True", "yes"),
        host=source.get("TIMEMATE_DOLL_MQTT_HOST", "").strip(),
        port=_env_int(source, "TIMEMATE_DOLL_MQTT_PORT", 1883, 1, 65535),
        pair_id=source.get("TIMEMATE_DOLL_MQTT_PAIR_ID", "").strip(),
        username=source.get("TIMEMATE_DOLL_MQTT_USERNAME") or None,
        password=source.get("TIMEMATE_DOLL_MQTT_PASSWORD") or None,
        tls_enabled=source.get("TIMEMATE_DOLL_MQTT_TLS", "0").strip() in ("1", "true", "True", "yes"),
        ca_file=source.get("TIMEMATE_DOLL_MQTT_CA_FILE") or None,
        client_id=source.get("TIMEMATE_DOLL_MQTT_CLIENT_ID", "timemate-api-doll").strip() or "timemate-api-doll",
        keepalive=_env_int(source, "TIMEMATE_DOLL_MQTT_KEEPALIVE", 60, 5, 3600),
    )


_default_bridge: DollMqttBridge | None = None


def set_default_bridge(bridge: DollMqttBridge | None) -> None:
    """Install the process-wide bridge (used by app startup and tests)."""
    global _default_bridge
    _default_bridge = bridge


def get_default_bridge() -> DollMqttBridge:
    """Return the installed bridge, or a disabled no-op bridge."""
    if _default_bridge is not None:
        return _default_bridge
    return DollMqttBridge(DollMqttSettings())

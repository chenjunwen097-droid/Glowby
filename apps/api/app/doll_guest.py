"""Test-phase guest debug API for the conflict-voice ESP32 node.

No login is involved: a guest can inspect the bound node, toggle breathing
guidance / recording suppression, and read/receive acoustic alerts. The whole
surface is gated by DOLL_GUEST_DEBUG=1 so it stays off in normal deployments.
"""

import os

from .accounts import now
from .db import one, rows, run
from .doll_bridge import get_default_bridge
from .validation import check


def guest_debug_enabled():
    return os.getenv('DOLL_GUEST_DEBUG', '').strip().lower() in ('1', 'true', 'yes', 'on')


def debug_binding():
    """The single node chosen for unattended bench debugging."""
    return one('select * from doll_bindings order by bound_at, rowid limit 1')


def guest_doll(path, d):
    check(guest_debug_enabled(), 404, 'Guest device debug is disabled')

    if path == 'device' and d is None:
        return dict(binding=debug_binding())

    if path == 'breathing' and d is not None:
        check(isinstance(d.get('active'), bool), 400)
        binding = check(debug_binding(), 409, 'Bind a device first')
        slots = [r['slot'] for r in rows(
            'select slot from doll_bindings where couple_id=? and slot in (?,?)',
            binding['couple_id'], 'A', 'B')]
        bridge = get_default_bridge()
        published = bridge.publish_breathing(
            binding['couple_id'], slots, d['active'])
        return dict(active=d['active'], published=published,
                    **bridge.degraded_fields())

    if path == 'recording' and d is not None:
        check(isinstance(d.get('active'), bool), 400)
        binding = check(debug_binding(), 409, 'Bind a device first')
        bridge = get_default_bridge()
        published = bridge.publish_recording(
            binding['couple_id'], binding['slot'], d['active'])
        return dict(active=d['active'], published=published,
                    **bridge.degraded_fields())

    if path == 'conflict-alerts' and d is None:
        binding = debug_binding()
        if not binding:
            return []
        return rows('''select id,event_id,device_id,slot,occurred_at,duration_ms,confidence,created_at
            from device_tentative_alerts where user_id=? and dismissed_at is null
            order by created_at desc limit 30''', binding['user_id'])

    if path.startswith('conflict-alerts/') and d is not None:
        parts = path.split('/')
        check(len(parts) == 3 and parts[2] == 'dismiss')
        binding = check(debug_binding(), 409, 'Bind a device first')
        result = run('''update device_tentative_alerts set dismissed_at=?
            where id=? and user_id=? and dismissed_at is null''',
            now(), parts[1], binding['user_id'])
        check(result.rowcount, 404)
        return dict(id=parts[1], dismissed=True)

    from .accounts import HTTPException
    raise HTTPException(404)

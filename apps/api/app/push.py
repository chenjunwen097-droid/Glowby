"""JPush （极光推送） sender + device registry.

Ported from the legacy backend. Auth is HTTP Basic with AppKey as
username and Master Secret as password, read from JPUSH_APP_KEY /
JPUSH_MASTER_SECRET env only; the secret is never logged or returned.
Without configuration every send is a silent no-op, so unconfigured
deployments keep working. Notification copy never carries message
body, capsule content, or status-card notes.
"""

import base64
import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request

from starlette.exceptions import HTTPException

from .accounts import check, limit
from .db import db, one, rows, run, session

# kind -> (title, body, in-app route). Routes are whitelisted again
# client-side before navigation.
COPY = {
    'chat': ('Glowby', '伴侣发来一条消息', '/messages'),
    'capsule': ('Glowby', '一枚情感胶囊到了', '/emotion/capsule'),
    'status': ('Glowby', '伴侣更新了状态卡', '/'),
    'miss': ('Glowby', '有人在想你', '/doll/light'),
    # Neutral lock-screen copy: review/archive never expose conflict
    # wording or content; detail is only visible inside the app.
    'review': ('Glowby', '麦麦有一条新提醒', '/review'),
    'archive': ('Glowby', '相处档案有更新', '/relationship-profile'),
    'light': ('Glowby', '伴侣的灯语更新了', '/doll/light'),
}

LIGHT_STATE_NAMES = {
    'home': '在家', 'out': '出门', 'bedtime': '睡前', 'presleep': '睡前',
    'sleep': '睡了', 'offline': '失联', 'lost': '失联',
    'waiting': '待配对', 'idle': '待配对', 'night': '守夜', 'dnd': '守夜',
}

# Per-sender push cooldown (seconds) for high-frequency light events:
# repeated miss / rapid state flips merge into one lock-screen push.
PUSH_COOLDOWN_SEC = {'miss': 300, 'light': 60}

# transport(url, body_bytes, headers) -> HTTP status; tests inject a fake.
transport = None


def _urllib_transport(url, body, headers):
    request = urllib.request.Request(url, data=body, headers=headers, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            return int(response.status)
    except urllib.error.HTTPError as error:
        return int(error.code)


def register(u, d):
    rid = d.get('registration_id')
    check(isinstance(rid, str) and 1 <= len(rid) <= 256)
    check(d.get('platform', 'android') == 'android')
    # registration_id is the primary key: a phone logging into another
    # account takes ownership of its row.
    run('''insert into push_devices(user_id,registration_id,platform,enabled)
           values(?,?,?,1) on conflict(registration_id) do update set
           user_id=excluded.user_id,platform=excluded.platform,enabled=1''',
        u, rid, 'android')
    return dict(registration_id=rid, platform='android', enabled=True)


def unregister(u, d):
    rid = d.get('registration_id')
    check(isinstance(rid, str) and 1 <= len(rid) <= 256)
    run('delete from push_devices where registration_id=? and user_id=?', rid, u)
    return dict(registration_id=rid, enabled=False)


def send(registration_ids, kind, body=None):
    app_key = os.getenv('JPUSH_APP_KEY', '').strip()
    master_secret = os.getenv('JPUSH_MASTER_SECRET', '').strip()
    if not registration_ids or not app_key or not master_secret:
        return False
    title, default_body, route = COPY[kind]
    body = body or default_body
    payload = {
        'platform': ['android'],
        'audience': {'registration_id': registration_ids[:1000]},
        'notification': {'android': {
            'alert': body, 'title': title,
            'extras': {'kind': kind, 'route': route},
        }},
        'options': {'time_to_live': 86400, 'apns_production': True},
    }
    credentials = base64.b64encode(f'{app_key}:{master_secret}'.encode()).decode()
    headers = {'Authorization': f'Basic {credentials}',
               'Content-Type': 'application/json'}
    data = json.dumps(payload, ensure_ascii=False).encode()
    send_transport = transport or _urllib_transport
    for attempt in range(3):
        try:
            status = send_transport('https://api.jpush.cn/v3/push', data, headers)
        except Exception:
            logging.warning('push transport error: kind=%s attempt=%d', kind, attempt)
            status = 0
        if 200 <= status < 300:
            return True
        if 400 <= status < 500:  # config/request problem: retrying cannot help
            logging.warning('push rejected: kind=%s status=%d', kind, status)
            return False
        if attempt < 2:
            time.sleep(0.5 * (2 ** attempt))
    logging.warning('push failed after retries: kind=%s', kind)
    return False


def _notify(couple_id, sender_id, kind, online, body=None):
    partner = one('''select user_id from couple_members
                     where couple_id=? and user_id<>?''', couple_id, sender_id)
    if not partner:
        return
    partner_id = partner['user_id']
    if online is not None and online(couple_id, partner_id):
        return  # already looking at the app; WS delivered it
    light = one('select state,dnd_enabled from doll_light_states where user_id=?',
                partner_id)
    if light and (light['dnd_enabled'] or light['state'] in ('night', 'dnd')):
        return  # 守夜： flag or state, either one means never light the phone
    devices = rows('''select registration_id from push_devices
                      where user_id=? and enabled=1''', partner_id)
    if not devices:
        return
    cooldown = PUSH_COOLDOWN_SEC.get(kind)
    if cooldown:
        try:
            limit(f'push-{kind}:{sender_id}', 1, cooldown)
        except HTTPException:
            return  # merged into the push already sent in this window
        db.commit()  # dispatch runs post-transaction; persist the cooldown
    send([d['registration_id'] for d in devices], kind, body)


def dispatch_events(events, online=None):
    """Derive pushes from committed realtime events (post-transaction)."""
    for couple_id, name, data in events:
        kind = sender_id = body = None
        if name == 'message.new':
            kind = 'capsule' if data.get('message_type') == 'capsule' else 'chat'
            sender_id = data.get('sender_id')
        elif name == 'relationship.state_card' and not data.get('removed'):
            kind, sender_id = 'status', data.get('user_id')
        elif name == 'doll_light' and data.get('state') == 'miss':
            kind, sender_id = 'miss', data.get('user_id')
        elif name == 'doll_light' and data.get('state_changed'):
            kind, sender_id = 'light', data.get('user_id')
            state_name = LIGHT_STATE_NAMES.get(data.get('state'))
            if state_name:
                body = f'伴侣的灯语变成了「{state_name}」'
        elif name in ('review.share_invited', 'review.share_accepted'):
            kind, sender_id = 'review', data.get('user_id')
        elif name in ('relationship.archive_updated', 'relationship.conflict_prompt'):
            kind, sender_id = 'archive', data.get('user_id')
        if kind and sender_id:
            try:
                with session():
                    _notify(couple_id, sender_id, kind, online, body)
            except Exception:
                logging.exception('push dispatch failed: kind=%s', kind)


def dispatch_async(events, online=None):
    if not events:
        return
    if transport is not None:  # test seam: run inline for determinism
        dispatch_events(list(events), online)
        return
    threading.Thread(target=dispatch_events, args=(list(events), online),
                     daemon=True).start()

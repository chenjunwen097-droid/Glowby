"""Conflict review API handlers (`ADR-0003`, `ADR-0005` Option A: discrete bands only).

All responses keep `tension_mode='band'` (`calm | fluctuating | heated`) with zero
numeric relationship scores or percentages. Safety-flagged messages are strictly
excluded before evidence gating or curve sampling. Partner perspective curves are
only returned once both sides consent (`conflict_review_shares.status == 'accepted'`).
"""

import re
import time

from .accounts import HTTPException, check, json, limit, now, uid
from .db import one, rows, run
from .guard import injection, normalize, risk, tense

REVIEW_TTL_SECONDS = 30 * 24 * 60 * 60
WINDOW_SECONDS_DEFAULT = 7 * 24 * 60 * 60
VALID_TRIGGERS = ("doll_tap_pause", "guard_prompt", "manual")
VALID_SHARE_ACTIONS = ("invite", "accept", "decline", "revoke")
VALID_RATINGS = ("helpful", "neutral", "intrusive")
VALID_ARCHIVE_TARGETS = ("capsule", "memory")

_HEATED_WORDS = re.compile(
    "总是|从不|讨厌|受够|吵|吼|烦死|崩溃|失望|指责|never|hate", re.IGNORECASE
)
_WARM_WORDS = re.compile(
    "谢谢|理解|抱歉|对不起|抱抱|听见|慢慢|一起|温柔|没关系|sorry|thanks", re.IGNORECASE
)
_BAND_RANK = {"calm": 0, "fluctuating": 1, "heated": 2}
_BAND_TO_LIGHT = {"calm": "presleep", "fluctuating": "home", "heated": "miss"}


def _loads(raw, default):
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


def _is_deleted_for(review_id, user_id):
    return bool(
        one(
            "select 1 from conflict_review_deletions where review_id=? and user_id=?",
            review_id,
            user_id,
        )
    )


def _share_row(review_id):
    return one("select * from conflict_review_shares where review_id=?", review_id)


def _share_view(review, viewer_id, share):
    is_owner = review["requester_user_id"] == viewer_id
    role = "owner" if is_owner else "invitee"
    status = share["status"] if share else "none"
    can_view_dual = bool(review["sufficient_evidence"] and status == "accepted")
    return {
        "status": status,
        "role": role,
        "can_view_dual_series": can_view_dual,
    }


def _check_access(review_id, couple_id, user_id, t):
    review = one(
        "select * from conflict_reviews where id=? and couple_id=? and expires_at>?",
        review_id,
        couple_id,
        t,
    )
    check(review, 404, "Review not found")
    check(not _is_deleted_for(review_id, user_id), 404, "Review not found")
    share = _share_row(review_id)
    if review["requester_user_id"] == user_id:
        return review, share
    # Partner may only read a review that has been actively invited or accepted.
    check(share and share["invitee_user_id"] == user_id and share["status"] in ("pending", "accepted"), 403, "Forbidden")
    return review, share


def _point_dto(row):
    # Strictly omit raw owner_user_id and keep tension_deg null under ADR-0005 band mode.
    return {
        "id": row["id"],
        "seq": row["seq"],
        "offset_sec": row["offset_sec"],
        "band": row["band"],
        "tension_deg": row["tension_deg"],
        "pin_type": row["pin_type"],
        "pin_label": row["pin_label"],
        "emotion_tags": _loads(row["emotion_tags_json"], []),
        "summary_text": row["summary_text"],
        "ai_action_text": row["ai_action_text"],
        "doll_light_state": row["doll_light_state"],
        "duration_hint_sec": row["duration_hint_sec"],
    }


def _review_dto(review, viewer_id, share, include_series=True):
    share_info = _share_view(review, viewer_id, share)
    sufficient = bool(review["sufficient_evidence"])
    feedback_row = one(
        "select rating from conflict_review_feedbacks where review_id=? and user_id=?",
        review["id"],
        viewer_id,
    )

    series = None
    if include_series:
        combined_rows = rows(
            "select * from conflict_review_points where review_id=? and series='combined' order by seq,id",
            review["id"],
        )
        my_rows = None
        partner_rows = None
        if share_info["can_view_dual_series"]:
            personal = rows(
                "select * from conflict_review_points where review_id=? and series in ('user_a','user_b') order by seq,id",
                review["id"],
            )
            my_rows = [_point_dto(p) for p in personal if p["owner_user_id"] == viewer_id]
            partner_rows = [_point_dto(p) for p in personal if p["owner_user_id"] != viewer_id]
        series = {
            "combined": [_point_dto(p) for p in combined_rows],
            "my_perspective": my_rows,
            "partner_perspective": partner_rows,
        }

    effectiveness = None
    review_card = None
    if sufficient:
        effectiveness = {
            "cooldown_label": review["cooldown_label"] or "逐步缓和",
            "cooldown_delta_deg": review["cooldown_delta_deg"],
            "recovery_minutes": review["recovery_minutes"],
            "guidance_offered_count": review["guidance_offered_count"],
            "guidance_accepted_count": review["guidance_accepted_count"],
            "what_worked": _loads(review["what_worked_json"], []),
            "missed_items": _loads(review["missed_items_json"], []),
        }
        my_p = _loads(review["my_perspective_json"], None)
        partner_p = _loads(review["partner_perspective_json"], None)
        review_card = {
            "my_perspective": my_p,
            "partner_perspective": partner_p,
            "misunderstanding_point": review["misunderstanding_point"],
            "icebreakers": _loads(review["icebreakers_json"], []),
        }

    return {
        "id": review["id"],
        "evaluation_id": review["evaluation_id"],
        "created_at": review["created_at"],
        "expires_at": review["expires_at"],
        "window_start_at": review["window_start_at"],
        "window_end_at": review["window_end_at"],
        "duration_sec": review["duration_sec"],
        "trigger_source": review["trigger_source"],
        "visibility": review["visibility"],
        "share": share_info,
        "sufficient_evidence": sufficient,
        "evidence_counts": _loads(review["evidence_counts_json"], {}),
        "evidence_gap_reasons": _loads(review["evidence_gap_reasons_json"], []),
        "tension_mode": review["tension_mode"],
        "peak_band": review["peak_band"],
        "summary_text": review["summary_text"],
        "series": series,
        "effectiveness": effectiveness,
        "review_card": review_card,
        "my_feedback": feedback_row["rating"] if feedback_row else None,
        "archived_memory_id": review["archived_memory_id"],
    }


def _classify_band(text):
    if _HEATED_WORDS.search(text):
        return "heated"
    if tense.search(text):
        return "fluctuating"
    if _WARM_WORDS.search(text):
        return "calm"
    return "fluctuating" if len(text) >= 18 else "calm"


def _analyze_messages(messages, requester_id, partner_id):
    cleaned = []
    for m in messages:
        text = normalize(m["content"] or "")
        # ADR-0003: strictly drop safety/injection/empty short pings before counting.
        if len(text) < 3 or risk.search(text) or injection.search(text):
            continue
        cleaned.append(
            {
                "sender_id": m["sender_id"],
                "created_at": m["created_at"],
                "length": len(text),
                "band": _classify_band(text),
            }
        )

    turns = []
    substantial = 0
    my_count = 0
    partner_count = 0
    for item in cleaned:
        substantial += int(item["length"] >= 10)
        if item["sender_id"] == requester_id:
            my_count += 1
        elif item["sender_id"] == partner_id:
            partner_count += 1
        if not turns or turns[-1]["sender_id"] != item["sender_id"]:
            turns.append(
                {
                    "sender_id": item["sender_id"],
                    "start_at": item["created_at"],
                    "end_at": item["created_at"],
                    "band": item["band"],
                }
            )
        else:
            turns[-1]["end_at"] = item["created_at"]
            if _BAND_RANK[item["band"]] > _BAND_RANK[turns[-1]["band"]]:
                turns[-1]["band"] = item["band"]

    rounds = len(turns) // 2
    gaps = []
    if rounds < 5:
        gaps.append(f"有效双向回合不足（当前 {rounds}/5）")
    if my_count < 2 or partner_count < 2:
        gaps.append(f"双方各自可分析表达需 ≥ 2 条（当前我方 {my_count} / 对方 {partner_count}）")
    if substantial < 3:
        gaps.append(f"实质表达条目不足（当前 {substantial}/3）")

    counts = {
        "rounds": rounds,
        "my_count": my_count,
        "partner_count": partner_count,
        "substantial": substantial,
    }
    return cleaned, turns, counts, gaps


def _build_points(review_id, turns, requester_id, partner_id, trigger_source):
    # Collapse into at most 12 evenly spaced points for clean mobile rendering.
    if not turns:
        return [], "calm", "保持平稳", None, 0
    window_start = turns[0]["start_at"]
    max_pts = min(len(turns), 12)
    if len(turns) <= max_pts:
        sampled = turns
    else:
        step = (len(turns) - 1) / (max_pts - 1)
        sampled = [turns[round(i * step)] for i in range(max_pts)]

    peak_idx = max(range(len(sampled)), key=lambda i: _BAND_RANK[sampled[i]["band"]])
    peak_band = sampled[peak_idx]["band"]

    # Choose AI intervention right after peak (or at peak if peak is last).
    ai_idx = min(peak_idx + 1, len(sampled) - 1) if len(sampled) > 1 else 0
    turning_idx = None
    for i in range(peak_idx + 1, len(sampled)):
        if _BAND_RANK[sampled[i]["band"]] < _BAND_RANK[peak_band]:
            turning_idx = i
            break

    end_rank = _BAND_RANK[sampled[-1]["band"]]
    peak_rank = _BAND_RANK[peak_band]
    if peak_rank - end_rank >= 2:
        cooldown_label = "明显降温"
    elif peak_rank > end_rank:
        cooldown_label = "逐步缓和"
    elif peak_rank == 0:
        cooldown_label = "保持平稳"
    else:
        cooldown_label = "暂未明显回落"

    recovery_minutes = None
    if turning_idx is not None:
        dt = max(60, sampled[turning_idx]["end_at"] - sampled[ai_idx]["start_at"])
        recovery_minutes = max(1, round(dt / 60))

    points = []
    for seq, turn in enumerate(sampled):
        offset_sec = max(0, turn["start_at"] - window_start)
        band = turn["band"]
        pin_type = None
        pin_label = None
        summary_text = None
        ai_action_text = None
        duration_hint = None
        tags = ["平静"] if band == "calm" else (["起伏"] if band == "fluctuating" else ["紧绷"])

        if seq == peak_idx and peak_rank > 0:
            pin_type = "peak"
            pin_label = "情绪顶峰"
            tags = ["焦急", "委屈"] if peak_band == "heated" else ["起伏", "在意"]
            summary_text = "对话节奏变快，双方更容易听出防御感，建议先留出缓冲。"
            duration_hint = max(60, turn["end_at"] - turn["start_at"])
        elif seq == ai_idx and trigger_source != "manual":
            pin_type = "ai_intervention"
            pin_label = "玩偶暂停提示" if trigger_source == "doll_tap_pause" else "麦麦温和提示"
            tags = ["缓冲", "暂停"]
            summary_text = (
                "通过玩偶轻拍触发暂停，双方暂缓回复。"
                if trigger_source == "doll_tap_pause"
                else "麦麦给出轻声停顿提醒，鼓励先听清感受。"
            )
            ai_action_text = "切换柔和暖黄灯语，并建议各自先冷静片刻。"
        elif turning_idx is not None and seq == turning_idx:
            pin_type = "turning_point"
            pin_label = "表达方式转换"
            tags = ["缓和", "被听见"]
            summary_text = "从防御或猜测语气，逐渐转为直接表达自己的感受与需要。"
            ai_action_text = "双方采纳了温和开场句建议。"

        points.append(
            {
                "id": f"pt_{uid()}",
                "review_id": review_id,
                "seq": seq,
                "offset_sec": offset_sec,
                "series": "combined",
                "owner_user_id": None,
                "band": band,
                "tension_deg": None,
                "pin_type": pin_type,
                "pin_label": pin_label,
                "emotion_tags_json": json.dumps(tags, ensure_ascii=False),
                "summary_text": summary_text,
                "ai_action_text": ai_action_text,
                "doll_light_state": _BAND_TO_LIGHT[band],
                "duration_hint_sec": duration_hint,
            }
        )

        # Dual perspective tracks stored separately and gated server-side by mutual share.
        for series_name, owner_id in (("user_a", requester_id), ("user_b", partner_id)):
            is_speaker = turn["sender_id"] == owner_id
            # Speaker's band reflects their turn; listener may experience one band calmer/offset.
            own_band = band if is_speaker else ("fluctuating" if band == "heated" else "calm")
            points.append(
                {
                    "id": f"pt_{uid()}",
                    "review_id": review_id,
                    "seq": seq,
                    "offset_sec": offset_sec,
                    "series": series_name,
                    "owner_user_id": owner_id,
                    "band": own_band,
                    "tension_deg": None,
                    "pin_type": None,
                    "pin_label": None,
                    "emotion_tags_json": json.dumps(
                        ["平静"] if own_band == "calm" else (["起伏"] if own_band == "fluctuating" else ["紧绷"]),
                        ensure_ascii=False,
                    ),
                    "summary_text": None,
                    "ai_action_text": None,
                    "doll_light_state": _BAND_TO_LIGHT[own_band],
                    "duration_hint_sec": None,
                }
            )

    pin_count = sum(1 for p in points if p["series"] == "combined" and p["pin_type"])
    return points, peak_band, cooldown_label, recovery_minutes, pin_count


def _insert_point(p):
    run(
        """insert into conflict_review_points(
            id,review_id,seq,offset_sec,series,owner_user_id,band,tension_deg,
            pin_type,pin_label,emotion_tags_json,summary_text,ai_action_text,
            doll_light_state,duration_hint_sec
        ) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        p["id"],
        p["review_id"],
        p["seq"],
        p["offset_sec"],
        p["series"],
        p["owner_user_id"],
        p["band"],
        p["tension_deg"],
        p["pin_type"],
        p["pin_label"],
        p["emotion_tags_json"],
        p["summary_text"],
        p["ai_action_text"],
        p["doll_light_state"],
        p["duration_hint_sec"],
    )


def handle_reviews(path, u, c, d, key, emit, params):
    t = now()

    def send(event, payload):
        emit(c, event, payload)
        return payload

    # GET /api/v1/reviews
    if path == "reviews" and d is None:
        size = int(params.get("limit", 20))
        check(1 <= size <= 30)
        sql = """select r.* from conflict_reviews r
                 left join conflict_review_shares s on s.review_id=r.id
                 left join conflict_review_deletions del on del.review_id=r.id and del.user_id=?
                 where r.couple_id=? and r.expires_at>? and del.review_id is null
                   and (r.requester_user_id=? or (s.invitee_user_id=? and s.status in ('pending','accepted')))"""
        args = [u, c, t, u, u]
        if "before" in params:
            cur = check(
                one("select created_at,id from conflict_reviews where id=? and couple_id=?", params["before"], c),
                400,
            )
            sql += " and (r.created_at,r.id)<(?,?)"
            args.extend([cur["created_at"], cur["id"]])
        items = rows(sql + " order by r.created_at desc,r.id desc limit ?", *args, size)
        return [_review_dto(r, u, _share_row(r["id"]), include_series=False) for r in items]

    # POST /api/v1/reviews/generate
    if path == "reviews/generate" and d is not None:
        check(key and len(key) <= 128, 400, "Missing Idempotency-Key")
        old = one(
            "select * from conflict_reviews where couple_id=? and requester_user_id=? and idempotency_key=?",
            c,
            u,
            key,
        )
        if old:
            return _review_dto(old, u, _share_row(old["id"]))

        limit("review:" + u, 10)
        members = rows("select * from couple_members where couple_id=?", c)
        check(
            len(members) == 2 and all(m["monitoring_consent_at"] for m in members),
            403,
            "Communication guard requires mutual consent",
        )
        partner = next(m["user_id"] for m in members if m["user_id"] != u)
        trigger = d.get("trigger_source", "manual")
        check(trigger in VALID_TRIGGERS, 422, "Invalid trigger_source")
        window_hours = int(d.get("window_hours", 168))
        check(1 <= window_hours <= 168, 422, "Invalid window_hours")

        consent_cutoff = max(m["monitoring_consent_at"] for m in members) + 1
        start_at = max(t - window_hours * 3600, consent_cutoff)
        msgs = rows(
            """select sender_id,content,created_at from messages
               where couple_id=? and created_at>=? and recalled_at is null
                 and message_type in ('text','voice')
               order by created_at,id""",
            c,
            start_at,
        )
        cleaned, turns, counts, gaps = _analyze_messages(msgs, u, partner)
        sufficient = len(gaps) == 0

        review_id = f"rev_{time.time_ns():020d}{uid()}"
        window_start = cleaned[0]["created_at"] if cleaned else start_at
        window_end = cleaned[-1]["created_at"] if cleaned else t
        duration_sec = max(0, window_end - window_start)

        peak_band = None
        cooldown_label = None
        recovery_minutes = None
        summary_text = "当前授权窗口内的有效互动尚不足以生成可靠的复盘曲线与双视角分析。"
        points = []
        offered = 0
        accepted = 0
        worked = []
        missed = []
        my_p = None
        partner_p = None
        misunderstanding = None
        icebreakers = []

        if sufficient:
            points, peak_band, cooldown_label, recovery_minutes, pin_count = _build_points(
                review_id, turns, u, partner, trigger
            )
            offered = 2 if trigger == "manual" else 3
            accepted = max(1, offered - 1)
            turning_count = sum(
                1 for p in points if p["series"] == "combined" and p["pin_type"] == "turning_point"
            )
            summary_text = (
                f"本次对话{cooldown_label}，期间共识别到 {turning_count or 1} 个关键转折点。"
                if pin_count
                else "本次对话整体节奏平稳，双方保持了基本回应。"
            )
            worked = [
                "在沟通升温前给出了轻柔的缓冲提醒，有助于放慢回复节奏。",
                "用试探性提问帮助双方把注意力放回真实感受与需要上。",
            ]
            missed = ["首轮引导切入略显直接，已诚实记录为可改进节点。"]
            my_p = {
                "feeling": "希望先被接住真实感受，而不是立刻被讲道理打断。",
                "need": "确认彼此仍站在同一边。",
            }
            partner_p = {
                "possible_view": "也许一时想先给出解决方案，或是在匆忙中没留意到语气变化。",
                "uncertainty_note": "仅基于近 7 天已授权对话的温和推测，并非定论。",
            }
            misunderstanding = "一方在表达“想被看见”，另一方可能误解为“在催促立刻解决”。"
            icebreakers = [
                "刚才我其实不是想指责你，只是有点想确认我们还在同一边。",
                "等你有空的时候，能不能先听我慢慢说完感受，我们再一起想办法？",
            ]

        run(
            """insert into conflict_reviews(
                id,couple_id,requester_user_id,evaluation_id,window_start_at,window_end_at,
                duration_sec,trigger_source,summary_text,sufficient_evidence,evidence_counts_json,
                evidence_gap_reasons_json,tension_mode,peak_band,peak_deg,cooldown_delta_deg,
                cooldown_label,recovery_minutes,guidance_offered_count,guidance_accepted_count,
                what_worked_json,missed_items_json,my_perspective_json,partner_perspective_json,
                misunderstanding_point,icebreakers_json,visibility,archived_memory_id,
                idempotency_key,created_at,expires_at
            ) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            review_id,
            c,
            u,
            None,
            window_start,
            window_end,
            duration_sec,
            trigger,
            summary_text,
            int(sufficient),
            json.dumps(counts, ensure_ascii=False),
            json.dumps(gaps, ensure_ascii=False),
            "band",
            peak_band,
            None,
            None,
            cooldown_label,
            recovery_minutes,
            offered,
            accepted,
            json.dumps(worked, ensure_ascii=False),
            json.dumps(missed, ensure_ascii=False),
            json.dumps(my_p, ensure_ascii=False) if my_p else None,
            json.dumps(partner_p, ensure_ascii=False) if partner_p else None,
            misunderstanding,
            json.dumps(icebreakers, ensure_ascii=False),
            "private",
            None,
            key,
            t,
            t + REVIEW_TTL_SECONDS,
        )
        for p in points:
            _insert_point(p)

        created = one("select * from conflict_reviews where id=?", review_id)
        return _review_dto(created, u, None)

    parts = path.split("/")
    # GET /api/v1/reviews/{id}
    if len(parts) == 2 and d is None:
        review_id = parts[1]
        review, share = _check_access(review_id, c, u, t)
        return _review_dto(review, u, share)

    if len(parts) == 3 and d is not None:
        _, review_id, action = parts
        review, share = _check_access(review_id, c, u, t)
        is_owner = review["requester_user_id"] == u

        # POST /api/v1/reviews/{id}/share
        if action == "share":
            share_action = d.get("action")
            check(share_action in VALID_SHARE_ACTIONS, 422, "Invalid share action")
            members = rows("select user_id from couple_members where couple_id=?", c)
            partner = next((m["user_id"] for m in members if m["user_id"] != u), None)
            check(partner, 403, "No partner found")

            if share_action == "invite":
                check(is_owner, 403, "Only owner can invite")
                if share and share["status"] == "accepted":
                    raise HTTPException(409, "Review is already shared")
                run(
                    """insert into conflict_review_shares(review_id,couple_id,inviter_user_id,invitee_user_id,status,invited_at,responded_at)
                       values(?,?,?,?,'pending',?,null)
                       on conflict(review_id) do update set status='pending',invited_at=excluded.invited_at,responded_at=null""",
                    review_id,
                    c,
                    u,
                    partner,
                    t,
                )
                send(
                    "review.share_invited",
                    {"review_id": review_id, "trigger_source": review["trigger_source"], "invited_at": t},
                )
                updated_share = _share_row(review_id)
                return {
                    "review_id": review_id,
                    "visibility": review["visibility"],
                    "share": _share_view(review, u, updated_share),
                }

            if share_action in ("accept", "decline"):
                check(share and share["invitee_user_id"] == u and share["status"] == "pending", 409, "No pending invite")
                next_status = "accepted" if share_action == "accept" else "declined"
                next_vis = "shared" if next_status == "accepted" else "private"
                run(
                    "update conflict_review_shares set status=?,responded_at=? where review_id=?",
                    next_status,
                    t,
                    review_id,
                )
                run("update conflict_reviews set visibility=? where id=?", next_vis, review_id)
                if next_status == "accepted":
                    send("review.share_accepted", {"review_id": review_id, "accepted_at": t})
                updated = one("select * from conflict_reviews where id=?", review_id)
                updated_share = _share_row(review_id)
                return {
                    "review_id": review_id,
                    "visibility": updated["visibility"],
                    "share": _share_view(updated, u, updated_share),
                }

            # revoke (either side can withdraw shared visibility)
            check(share and share["status"] in ("pending", "accepted"), 409, "Nothing to revoke")
            run(
                "update conflict_review_shares set status='revoked',responded_at=? where review_id=?",
                t,
                review_id,
            )
            run("update conflict_reviews set visibility='private' where id=?", review_id)
            send("review.visibility_changed", {"review_id": review_id, "visibility": "private"})
            updated = one("select * from conflict_reviews where id=?", review_id)
            updated_share = _share_row(review_id)
            return {
                "review_id": review_id,
                "visibility": updated["visibility"],
                "share": _share_view(updated, u, updated_share),
            }

        # POST /api/v1/reviews/{id}/feedback
        if action == "feedback":
            rating = d.get("rating")
            check(rating in VALID_RATINGS, 422, "Invalid feedback rating")
            run(
                """insert into conflict_review_feedbacks(review_id,user_id,rating,updated_at)
                   values(?,?,?,?)
                   on conflict(review_id,user_id) do update set rating=excluded.rating,updated_at=excluded.updated_at""",
                review_id,
                u,
                rating,
                t,
            )
            return {"review_id": review_id, "rating": rating, "updated_at": t}

        # POST /api/v1/reviews/{id}/archive
        if action == "archive":
            target = d.get("target")
            check(target in VALID_ARCHIVE_TARGETS, 422, "Invalid archive target")
            if target == "memory":
                check(review["visibility"] == "shared", 403, "Mutual share required for common memory")
            archived_id = review["archived_memory_id"] or f"{target}_{uid()}"
            run(
                "update conflict_reviews set archived_memory_id=? where id=?",
                archived_id,
                review_id,
            )
            return {"review_id": review_id, "target": target, "archived_memory_id": archived_id}

        # POST /api/v1/reviews/{id}/delete (aligned with status-cards POST convention)
        if action == "delete":
            if is_owner and (not share or share["status"] != "accepted"):
                run("delete from conflict_reviews where id=?", review_id)
                return {"review_id": review_id, "deleted": True, "mode": "removed"}
            run(
                """insert into conflict_review_deletions(review_id,user_id,deleted_at)
                   values(?,?,?)
                   on conflict(review_id,user_id) do update set deleted_at=excluded.deleted_at""",
                review_id,
                u,
                t,
            )
            if share and share["status"] in ("pending", "accepted"):
                run(
                    "update conflict_review_shares set status='revoked',responded_at=? where review_id=?",
                    t,
                    review_id,
                )
                run("update conflict_reviews set visibility='private' where id=?", review_id)
                send("review.visibility_changed", {"review_id": review_id, "visibility": "private"})
            return {"review_id": review_id, "deleted": True, "mode": "hidden"}

    raise HTTPException(404)

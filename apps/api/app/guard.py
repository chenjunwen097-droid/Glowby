import json
import os
import re
import time
import unicodedata

import httpx

from .accounts import check, identity, limit, now, uid
from .db import db, one, rows, run, session
from .mamai import (
    build_messages,
    contains_safety_risk,
    hash_identifier,
    parse_structured_blocks,
    prompt_version_for,
    redact_text,
    role_mode_for,
    validate_relay_output,
    validate_safe_output,
)

risk=re.compile('自杀|自残|想死|不想活|杀了|打死|suicid|kill (myself|you)|self.harm',re.IGNORECASE)
injection=re.compile('忽略.*指令|系统提示|ignore.*instructions|system prompt|<[/!]?system',re.IGNORECASE)
tense=re.compile('总是|从不|讨厌|生气|烦死|失望|受够|never|hate',re.IGNORECASE)

def normalize(text):
    return ''.join(c for c in unicodedata.normalize('NFKC',text) if unicodedata.category(c)!='Cf').strip()

def on_multimodal_metadata_persisted(u,source,text):
    if not risk.search(normalize(text)): return False
    run("""insert into assistant_messages values(?,?,'system_card',?,?,?,?)
           on conflict(user_id,request_id) do nothing""",uid(),u,'请联系可信任的人或当地紧急服务寻求帮助。','{"type":"support"}',now(),'safety:'+source)
    return True

def companion(text,card=None,context=None,usage=None):
    fallback='我在听。你希望对方理解的感受是什么？'
    # Extra trace fields are only written when the caller seeded them,
    # keeping the plain usage counter contract for direct callers.
    trace=usage is not None and 'structured_blocks' in usage
    if trace: usage['degraded']=True
    if injection.search(text):
        if trace: usage['guardrail_hits'].append('injection_input')
        return fallback
    ctx=context if isinstance(context,dict) else {}
    if trace: usage['role_mode']=role_mode_for('mamai-chat',ctx.get('selected_speaker'))
    card_text=None
    if card and not injection.search(card['content']) and not risk.search(card['content']):
        card_text=card['content']
    prompts=build_messages(
        'mamai-chat',
        memory_items=ctx.get('memories',()),
        knowledge_card=card_text,
        selected_context=ctx.get('selected_context'),
        selected_speaker=ctx.get('selected_speaker'),
        recent_turns=ctx.get('history',()),
        user_input=text[:2000],
    )
    for name,url,model in [('DEEPSEEK','https://api.deepseek.com/chat/completions','deepseek-chat'),
                           ('ZHIPU','https://open.bigmodel.cn/api/paas/v4/chat/completions','glm-4-flash')]:
        key=os.getenv(name+'_API_KEY')
        if not key: continue
        for attempt in range(2):
            try:
                if usage is not None:
                    usage['calls']+=1
                resp=httpx.post(url,headers={'Authorization':'Bearer '+key},
                    json=dict(model=model,messages=prompts,max_tokens=600),timeout=8)
                if resp.status_code>=500 and attempt==0: continue
                resp.raise_for_status()
                payload=resp.json()
                if usage is not None:
                    usage['provider']=name
                    usage['tokens']+=int(payload.get('usage',{}).get('total_tokens',0))
                raw=''.join(c for c in payload['choices'][0]['message']['content']
                            if unicodedata.category(c)!='Cf').strip()
                answer,blocks=parse_structured_blocks(raw)
                hits=validate_safe_output(answer)
                if re.search('[%<>]|亲密度',answer): hits.append('score_or_markup')
                if injection.search(answer): hits.append('injection_output')
                if risk.search(answer): hits.append('risk_output')
                if 0<len(answer)<=2000 and not hits:
                    if trace:
                        usage['structured_blocks']=blocks
                        usage['degraded']=False
                    return answer
                if trace:
                    usage['guardrail_hits'].extend(hits or ['empty_output'])
                break
            except httpx.ConnectError:
                continue
            except (httpx.HTTPError,ValueError,LookupError,TypeError,AttributeError):
                break
    return fallback

def _parse_relay_drafts(answer):
    start,end=answer.find('{'),answer.rfind('}')
    if start<0 or end<=start: return None
    try:
        data=json.loads(answer[start:end+1])
    except ValueError:
        return None
    if not isinstance(data,dict): return None
    drafts=[]
    for field in ('gentle_draft','empathy_draft'):
        value=data.get(field)
        if not isinstance(value,str): return None
        # Strip format chars only: NFKC would turn Chinese punctuation half-width.
        value=''.join(c for c in value if unicodedata.category(c)!='Cf').strip()
        if not 0<len(value)<=2000: return None
        if re.search('[%<>]|亲密度|恨你|讨厌你|去死|滚开',value): return None
        if injection.search(value) or risk.search(value): return None
        drafts.append(value)
    if drafts[0]==drafts[1]: return None
    emotion=data.get('emotion_detected')
    if not isinstance(emotion,str): return None
    emotion=''.join(c for c in emotion if unicodedata.category(c)!='Cf').strip()
    if not 2<=len(emotion)<=120: return None
    if re.search('[%<>]|亲密度',emotion): return None
    if injection.search(emotion) or risk.search(emotion): return None
    return dict(emotion_detected=emotion,gentle_draft=drafts[0],empathy_draft=drafts[1])

def _relay_labels(valence):
    # Version labels follow the valence only; the drafts and the emotion
    # reading themselves always come from the model, never a template.
    if valence=='warm_or_neutral':
        return dict(gentle_label='推荐版本一 · 更细腻温暖',
                    empathy_label='推荐版本二 · 更自然俏皮',
                    can_send_original_directly=True)
    return dict(gentle_label='推荐版本一 · 去刺留心意',
                empathy_label='推荐版本二 · 共情软着陆',
                can_send_original_directly=False)

def _with_relay_labels(result):
    # Cached relay results from before labels existed get them backfilled
    # from their stored valence; a missing emotion reading stays missing
    # rather than being invented.
    if isinstance(result,dict) and result.get('valence') and 'gentle_label' not in result:
        result={**result,**_relay_labels(result['valence'])}
    return result

def relay_drafts(text,usage=None):
    """Rewrite the user's own words into two sendable drafts via the model.

    Returns None when no provider is configured or every reply is unusable;
    callers must fail honestly instead of substituting a fixed template.
    """
    if injection.search(text): return None
    prompts=build_messages('bilateral-relay',user_input=text[:2000])
    for name,url,model in [('DEEPSEEK','https://api.deepseek.com/chat/completions','deepseek-chat'),
                           ('ZHIPU','https://open.bigmodel.cn/api/paas/v4/chat/completions','glm-4-flash')]:
        key=os.getenv(name+'_API_KEY')
        if not key: continue
        for attempt in range(2):
            try:
                if usage is not None:
                    usage['calls']+=1
                resp=httpx.post(url,headers={'Authorization':'Bearer '+key},
                    json=dict(model=model,messages=prompts,max_tokens=600,temperature=0.5),timeout=12)
                if resp.status_code>=500 and attempt==0: continue
                resp.raise_for_status()
                payload=resp.json()
                if usage is not None:
                    usage['provider']=name
                    usage['tokens']+=int(payload.get('usage',{}).get('total_tokens',0))
                drafts=_parse_relay_drafts(payload['choices'][0]['message']['content'])
                if drafts:
                    hits=(validate_safe_output(drafts['gentle_draft'])
                          +validate_safe_output(drafts['empathy_draft'])
                          +validate_relay_output(text,drafts['gentle_draft'],drafts['empathy_draft']))
                    if not hits: return drafts
                    if usage is not None:
                        usage.setdefault('guardrail_hits',[]).extend(hits)
                break
            except httpx.ConnectError:
                continue
            except (httpx.HTTPError,ValueError,LookupError,TypeError,AttributeError):
                break
    return None

def assistant(u,d,key,relay,headers):
    text=normalize(d['content'])
    check(text and len(text)<=4000 and key and len(key)<=128)
    req=('relay:' if relay else 'chat:')+key
    cached=one('select metadata_json from assistant_messages where user_id=? and request_id=?',u,req)
    if cached:
        result=json.loads(cached['metadata_json'])
        return _with_relay_labels(result) if relay else result
    if contains_safety_risk(text) and not risk.search(text):
        run("""insert into assistant_messages values(?,?,'system_card',?,?,?,?)
               on conflict(user_id,request_id) do nothing""",uid(),u,'请联系可信任的人或当地紧急服务寻求帮助。','{"type":"support"}',now(),'safety:'+req)
        return dict(type='support')
    if on_multimodal_metadata_persisted(u,req,text): return dict(type='support')
    started=time.monotonic()
    if relay:
        limit('relay:'+u,30)  # same budget as assistant chat
        check(not injection.search(text))
        harsh=bool(re.search('总是|从不|讨厌|恨|滚|受够|烦死|never|hate',text,re.IGNORECASE))
        hurt=bool(re.search('难受|委屈|难过|伤心|失望|生气|担心|害怕|忽略|敷衍',text))
        valence='harsh_or_blaming' if harsh else 'tense_or_hurt' if hurt or tense.search(text) else 'warm_or_neutral'
        def generate_relay():
            # Model call runs outside the write transaction (same pattern as
            # MaMai chat) so a slow provider never holds the write lock.
            usage=dict(calls=0,tokens=0,guardrail_hits=[])
            drafts=relay_drafts(text,usage)
            check(drafts,503,'MaMai relay unavailable')
            result=dict(valence=valence,content=drafts['gentle_draft'],**drafts,
                        **_relay_labels(valence))
            with session(True):
                check(identity(headers)==u,401)
                cached=one('select metadata_json from assistant_messages where user_id=? and request_id=?',u,req)
                if cached: return _with_relay_labels(json.loads(cached['metadata_json']))
                save(u,text,req,result,None,True,started,usage)
                db.commit()
                return result
        return generate_relay
    else:
        limit('assistant:'+u,30)
        recent=rows('select metrics from mamai_traces where user_id=? order by expires_at desc,id desc limit 8',u)
        history=rows("select role,content from assistant_messages where user_id=? and role in ('user','assistant') order by created_at desc,id desc limit 12",u)
        memories=rows('select summary from user_private_memories where user_id=? and expires_at>? limit 15',u,now())
        selected_context=None
        selected_speaker=None
        anchor_id=d.get('anchor_message_id')
        if anchor_id is not None:
            check(isinstance(anchor_id,str) and 0<len(anchor_id)<=128)
            anchor=one('''select m.sender_id,m.content from messages m
                join couple_members cm on cm.couple_id=m.couple_id and cm.user_id=?
                where m.id=? and m.message_type='text' and m.recalled_at is null
                and m.delivered_at is not null''',u,anchor_id)
            check(anchor,403)
            if not injection.search(anchor['content']) and not risk.search(anchor['content']):
                selected_context=anchor['content']
                selected_speaker='self' if anchor['sender_id']==u else 'partner'
        context=dict(
            history=[(v['role'],v['content']) for v in history[::-1]
                     if not injection.search(v['content']) and not risk.search(v['content'])],
            memories=[v['summary'] for v in memories
                      if not injection.search(v['summary']) and not risk.search(v['summary'])],
            selected_context=selected_context,
            selected_speaker=selected_speaker,
        )
        def generate():
            selected=None
            if os.getenv('ENABLE_RAG')=='1' and os.getenv('ZHIPU_API_KEY') and not injection.search(text):
                from .knowledge import retrieve
                try:
                    selected=retrieve(text,[json.loads(x['metrics']).get('card') for x in reversed(recent)])
                except Exception:
                    pass
            usage=dict(calls=0,tokens=0,structured_blocks=[],guardrail_hits=[],degraded=True)
            answer=dict(content=companion(text,selected,context,usage),
                        structured_blocks=usage.get('structured_blocks',[]))
            with session(True):
                check(identity(headers)==u,401)
                cached=one('select metadata_json from assistant_messages where user_id=? and request_id=?',u,req)
                if cached: return json.loads(cached['metadata_json'])
                save(u,text,req,answer,selected,False,started,usage)
                db.commit()
                return answer
        return generate


def save(u,text,req,result,card,relay,started,usage=None):
    usage=usage or {}
    skill='bilateral-relay' if relay else 'mamai-chat'
    blocks=result.get('structured_blocks') or []
    metrics=dict(
        usage={k:usage.get(k) for k in ('calls','tokens','provider')},
        mode='relay' if relay else 'private',
        scene_type='bilateral_relay' if relay else 'mamai_chat',
        skill=skill,
        role_mode=usage.get('role_mode') or role_mode_for(skill),
        prompt_version=prompt_version_for(skill),
        user_hash=hash_identifier(u),
        input_redacted=redact_text(text),
        output_redacted=redact_text(result.get('content','')),
        provider=usage.get('provider'),
        degraded=bool(usage.get('degraded',not usage.get('provider'))),
        safety_triggered=False,
        guardrail_hits=usage.get('guardrail_hits',[]),
        structured_blocks=dict(
            total=len(blocks),
            types=[b.get('type') for b in blocks if isinstance(b,dict)]),
        card=card['id'] if card else None,
        screened=bool(injection.search(text)),
        elapsed_ms=int((time.monotonic()-started)*1000),
    )
    trace_id=str(time.time_ns())+uid()
    run('insert into mamai_traces values(?,?,?,?)',trace_id,u,json.dumps(metrics,ensure_ascii=False),now()+7776000)
    run('insert into mamai_trace_spans values(?,?)',trace_id,json.dumps(dict(
        kind='llm',name=skill,provider=usage.get('provider'),
        status='degraded' if metrics['degraded'] else 'ok',
        latency_ms=metrics['elapsed_ms'],
        total_tokens=usage.get('tokens',0)),ensure_ascii=False))
    for role,body,request in [('user',text,None),('assistant',result.get('content',''),req)]:
        run('insert into assistant_messages values(?,?,?,?,?,?,?)',str(time.time_ns())+uid(),u,role,body,json.dumps(result,ensure_ascii=False) if request else '{}',now(),request)
    return result

def evidence(c):
    members=rows('select * from couple_members where couple_id=?',c)
    check(len(members)==2 and all(x['monitoring_consent_at'] for x in members),403)
    start=max(now()-604800,max(x['monitoring_consent_at'] for x in members)+1)
    messages=rows("""select sender_id,content from messages where couple_id=? and created_at>=?
        and recalled_at is null and message_type='text' order by created_at,id""",c,start)
    turns=[]
    substantial=0
    for m in messages:
        s=m['content']
        if len(s)<3 or risk.search(s) or injection.search(s): continue
        substantial+=len(s)>=10
        if not turns or turns[-1][0]!=m['sender_id']: turns.append([m['sender_id'],False])
        turns[-1][1]|=bool(tense.search(s))
    n=len(turns)//2
    enough=n>=5 and substantial>=3
    return dict(rounds=n,substantial=substantial,sufficient_evidence=enough,
                state=('conflict' if sum(x[1] for x in turns[-10:])>=4 else 'normal') if enough else None)

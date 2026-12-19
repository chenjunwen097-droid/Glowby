"""Import normalized JSON exported from the reviewed card catalog."""
import json
import math
import os
import sys
from collections import Counter

import httpx

from .db import db, rows, run, session, url


def embedding(text):
    response=httpx.post('https://open.bigmodel.cn/api/paas/v4/embeddings',
        headers={'Authorization':'Bearer '+os.environ['ZHIPU_API_KEY']},
        json=dict(model='embedding-3',dimensions=1024,input=text),timeout=20)
    response.raise_for_status()
    vector=response.json()['data'][0]['embedding']
    if len(vector)!=1024 or not all(math.isfinite(v) for v in vector): raise ValueError('Invalid embedding')
    return json.dumps(vector)

def seed(cards):
    if not url or Counter(x['category'] for x in cards)!={'film':20,'theory':20,'counselor':20} or len({x['id'] for x in cards})!=60:
        raise ValueError('Expected PostgreSQL and 60 distinct reviewed cards')
    for card in cards:
        tags=json.dumps(card['conflict_tags']+card['applicable_skills'],ensure_ascii=False).replace('private-vent-reflection','mamai-chat')
        run('''insert into knowledge_cards values(?,?,?,?,?,?::vector) on conflict(id)
            do update set tags=excluded.tags,content=excluded.content,embedding=excluded.embedding,
            category=excluded.category,region=excluded.region''',card['id'],card['category'],tags,
            card.get('region'),card['content'],embedding(card['content']))
        db.commit()
    db.commit()

def rrf(rankings,recent):
    score=Counter()
    for ranking in rankings:
        for rank,item in enumerate(ranking,1):
            if item not in recent[-8:]: score[item]+=1/(60+rank)
    return [k for k,_ in score.most_common()]

def retrieve(text,recent):
    if not url: return None
    with session(): cards=rows('select id,tags,category,content from knowledge_cards')
    if not cards: return None
    by_id={x['id']:x for x in cards}
    matches=Counter({x['id']:sum(tag in text for tag in json.loads(x['tags'])) for x in cards})
    keyword=[k for k,v in matches.most_common() if v]
    vector=embedding(text)
    with session(): semantic=[x['id'] for x in rows('select id from knowledge_cards order by embedding <=> ?::vector limit 10',vector)]
    ids=rrf([keyword,semantic],[k if by_id.get(k,{}).get('category')!='theory' else None for k in recent])
    return by_id[ids[0]] if ids else None

if __name__=='__main__':
    with open(sys.argv[1]) as src: seed(json.load(src))

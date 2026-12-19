"""把 knowledge/cards 的 60 张 Markdown 卡转成 RAG Seed JSON。

输出字段与 app.knowledge.seed() 的入参一致：
id / category / content / conflict_tags / applicable_skills / region。
M1 保持 ENABLE_RAG=0，本脚本只做离线转换，不发任何外部请求；
真正导入（生成 embedding）等 RAG 开启时执行：
    python scripts/export_knowledge_seed.py > cards.json
    python -m app.knowledge cards.json
"""
import json
import sys
from collections import Counter
from pathlib import Path

LIST_FIELDS = ('conflict_tags', 'applicable_skills')
SCALAR_FIELDS = ('id', 'category', 'region')


def parse_card(path):
    text = path.read_text(encoding='utf-8')
    if not text.startswith('---\n'):
        raise ValueError(f'{path}: missing frontmatter')
    head, _, body = text[4:].partition('\n---\n')
    meta = {}
    current = None
    for line in head.splitlines():
        if line.startswith('- ') and current in LIST_FIELDS:
            meta[current].append(line[2:].strip())
        elif ':' in line:
            key, _, value = line.partition(':')
            current = key.strip()
            value = value.strip()
            meta[current] = [value] if current in LIST_FIELDS and value else \
                [] if current in LIST_FIELDS else value
    card = {field: meta.get(field) for field in SCALAR_FIELDS}
    card.update({field: meta.get(field, []) for field in LIST_FIELDS})
    card['content'] = body.strip()
    if not all(card[field] for field in SCALAR_FIELDS + LIST_FIELDS) or not card['content']:
        raise ValueError(f'{path}: incomplete card {card}')
    return card


def export_cards(root):
    cards = [parse_card(p) for p in sorted(Path(root).glob('*/*.md'))]
    counts = Counter(x['category'] for x in cards)
    if counts != {'film': 20, 'theory': 20, 'counselor': 20} or \
            len({x['id'] for x in cards}) != 60:
        raise ValueError(f'Expected 60 distinct reviewed cards, got {counts}')
    return cards


if __name__ == '__main__':
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else \
        Path(__file__).resolve().parents[1] / 'knowledge' / 'cards'
    json.dump(export_cards(root), sys.stdout, ensure_ascii=False, indent=1)
    print()

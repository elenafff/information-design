"""
Checks that every paragraph of content.md is on the page (index.html).
Run: python3 tools/check_content.py
"""
import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
page = html.unescape(re.sub(r'<[^>]+>', ' ', (ROOT / 'index.html').read_text()))
page = re.sub(r'\s+', ' ', page)

# Labels in content.md that are notes for me, not story text
NOT_STORY = {'Introduction', '(to be put below the flywheel)'}
SCENE_LABEL = re.compile(r'^Scene \d+:?$')

missing = 0
total = 0
for block in (ROOT / 'content.md').read_text().split('\n\n'):
    for line in block.strip().split('\n'):
        line = line.strip()
        if not line or line in NOT_STORY or SCENE_LABEL.match(line):
            continue
        total += 1
        if re.sub(r'\s+', ' ', line) not in page:
            missing += 1
            print('MISSING:', line[:90])
print(f'{total - missing} of {total} paragraphs are on the page')

"""
Builds the story steps from content.md.

content.md is the source for every word of the story. This script:
  1. reads content.md and numbers its paragraphs,
  2. places each paragraph (or a part of one) in a step, using the table
     SCENES below: which composition (layout), which stage moment and
     which data panel go with it,
  3. writes the steps into index.html (between the STORY-STEPS markers)
     and the step map into script.js (between the STORY-MAP markers).

Run it again after editing content.md or the table:
    python3 tools/build_story.py

Then check that nothing was lost:
    python3 tools/check_content.py
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

paragraphs = [p.strip() for p in (ROOT / 'content.md').read_text().split('\n\n') if p.strip()]


def part(index, start=None, end=None):
    """A paragraph, or the piece of it between two phrases (start is kept)."""
    text = paragraphs[index]
    if start:
        text = text[text.index(start):]
    if end:
        text = text[:text.index(end)]
    return text.strip()


def lines(index, n):
    """One line of a paragraph that has line breaks inside it."""
    return paragraphs[index].split('\n')[n].strip()


# The flywheel explanation goes under the flywheel (content.md says so)
FLYWHEEL_CAPTION = paragraphs[14].split('\n', 1)[1].strip()
INTRO_SUBTITLE = paragraphs[1]

# Compositions (style.css, "Compositions"):
#   hero-l / hero-r     the object large, text on the left / right, no chart
#   inset-l / inset-r   the object large, the chart beside it
#   data-l / data-r     the chart grows large, the object steps back
#   wide-l / wide-r     a wide diagram or map, no chart
#   plate-l / plate-r   a large picture; with a chart, the picture makes room
#   portrait-l          the portrait picture (Scene 9)
#   receipt-r           the receipt in the middle, chart left, text right
#   flywheel            the hero phone and the 4Ps flywheel
# Each step: (text, layout, stage moment, panel or None, options)
S = lambda text, layout, stage, panel=None, **opts: dict(text=text, layout=layout, stage=stage, panel=panel, **opts)

SCENES = [
    dict(n=1, title='You were looking at something else', steps=[
        S(part(3, end="You're not necessarily"), 'hero-l', '1-1'),
        S(part(3, start="You're not necessarily"), 'hero-l', '1-1b'),
        S(paragraphs[4], 'inset-l', '1-2', ['waffle', 'aware']),
        S(paragraphs[5], 'inset-l', '1-3', ['stat', 'metaAds']),
        S(paragraphs[6], 'inset-l', '1-3', ['stat', 'google']),
        S(paragraphs[7], 'data-l', '1-4', ['superBowl']),
        S(paragraphs[8], 'data-l', '1-5', ['spend']),
        S(paragraphs[9], 'hero-l', '1-5'),
    ]),
    dict(n=2, title='You look at the phone case', steps=[
        S(paragraphs[11], 'hero-l', '2-1'),
        S(part(12, end='By late 2025'), 'data-l', '2-2', ['users', 3]),
        S(part(12, start='By late 2025'), 'data-l', '2-3', ['users', 3]),
        S(paragraphs[13], 'flywheel', '2-4', ['strategy'], flywheel=True),
        S(paragraphs[15], 'hero-l', '2-3'),
    ]),
    dict(n=3, title='You compare prices', steps=[
        S(paragraphs[17], 'inset-r', '3-1', ['prices', 1]),
        S(paragraphs[18], 'inset-r', '3-1', ['prices', 1]),
        S(paragraphs[19], 'inset-r', '3-2', ['dumbbell']),
        S(part(20, end='The only exception'), 'inset-r', '3-3', ['prices', 3]),
        S(part(20, start='The only exception'), 'inset-r', '3-4', ['prices', 4]),
        S(paragraphs[21], 'data-r', '3-6', ['study']),
        S(paragraphs[22], 'data-r', '3-6', ['heatmap']),
        S(paragraphs[23], 'hero-r', '3-5'),
        S(paragraphs[24], 'inset-r', '3-5', ['prices', 5]),
        S(paragraphs[25], 'inset-r', '3-5', ['prices', 5]),
        S(paragraphs[26], 'hero-r', '3-6'),
    ]),
    dict(n=4, title='You place the order', steps=[
        S(paragraphs[28], 'hero-l', '4-1'),
        S(paragraphs[29], 'hero-l', '4-2'),
        S(paragraphs[30], 'data-l', '4-2', ['gmv', 1]),
        S(paragraphs[31], 'data-l', '4-2', ['gmv', 4]),
        S(paragraphs[32], 'inset-l', '4-2', ['stat', 'orders']),
        S(paragraphs[33], 'inset-l', '4-2', ['stat', 'orders']),
        S(paragraphs[34], 'data-l', '4-2', ['revenueMix']),
        S(paragraphs[35], 'data-l', '4-2', ['gmv', 4]),
        S(paragraphs[36], 'data-l', '4-2', ['gmv', 4]),
        S(paragraphs[37], 'hero-l', '4-2'),
        S(paragraphs[38], 'hero-l', '4-3'),
    ]),
    dict(n=5, title='Temu receives the order', steps=[
        S(paragraphs[40], 'wide-l', '5-1'),
        S(paragraphs[41], 'wide-l', '5-1'),
        S(paragraphs[42], 'wide-l', '5-1'),
        S(paragraphs[43], 'wide-l', '5-2'),
        S(paragraphs[44], 'wide-l', '5-2'),
        S(paragraphs[45], 'wide-l', '5-2'),
        S(paragraphs[46], 'wide-l', '5-2'),
        S(paragraphs[47], 'wide-l', '5-2'),
        S(paragraphs[48], 'wide-l', '5-2'),
        S(paragraphs[49], 'wide-l', '5-2'),
    ]),
    dict(n=6, title='Made in China', steps=[
        S(paragraphs[51], 'plate-l', '6-1'),
        S(paragraphs[52], 'plate-l', '6-1'),
        S(paragraphs[53], 'plate-l', '6-1', ['stat', 'labor']),
        S(paragraphs[54], 'plate-l', '6-2', ['stat', 'materials']),
        S(paragraphs[55], 'plate-l', '6-2', ['stat', 'materials']),
        S(paragraphs[56], 'plate-l', '6-2'),
        S(paragraphs[57], 'plate-l', '6-2'),
        S(paragraphs[58], 'plate-l', '6-2', ['margins']),
        S(paragraphs[59], 'plate-l', '6-2', ['margins']),
        S(paragraphs[60], 'plate-l', '6-2', ['margins']),
        S(paragraphs[61], 'plate-l', '6-2', ['margins']),
        S(paragraphs[62], 'plate-l', '6-3'),
    ]),
    dict(n=7, title='The package flies from China to the U.S.', steps=[
        S(paragraphs[64], 'wide-r', '7-1'),
        S(paragraphs[65], 'wide-r', '7-1'),
        S(paragraphs[66], 'wide-r', '7-1'),
        S(paragraphs[67], 'plate-r', '7-1', ['deMinimis', 1]),
        S(part(68, end='Temu alone'), 'plate-r', '7-2', ['waffle', 'chinaShare']),
        S(part(68, start='Temu alone'), 'plate-r', '7-3', ['stat', 'temuDaily']),
        S(paragraphs[69], 'plate-r', '7-3', ['stat', 'temuDaily']),
        S(paragraphs[70], 'wide-r', '7-4'),
        S(paragraphs[71], 'wide-r', '7-4'),
        S(paragraphs[72], 'wide-r', '7-4'),
    ]),
    dict(n=8, title='The tariff', poster=True, steps=[
        S(lines(75, 0), 'plate-l', '8-1', ['explainer'], heading=paragraphs[74]),
        S(lines(75, 1), 'plate-l', '8-1', ['explainer']),
        S(paragraphs[76], 'plate-l', '8-1', ['deMinimis', 1]),
        S(paragraphs[77], 'plate-l', '8-1', ['deMinimis', 1]),
        S(paragraphs[78], 'plate-l', '8-1', ['explainer']),
        S(paragraphs[80], 'plate-l', '8-2', ['timeline', 1], heading=paragraphs[79]),
        S(paragraphs[81], 'plate-l', '8-2', ['timeline', 1]),
        S(paragraphs[82], 'plate-l', '8-2', ['timeline', 1]),
        S(paragraphs[83], 'plate-l', '8-3', ['timeline', 2]),
        S(paragraphs[84], 'plate-l', '8-3', ['deMinimis', 2]),
        S(paragraphs[85], 'plate-l', '8-3', ['deMinimis', 2]),
        S(paragraphs[87], 'plate-l', '8-4', heading=paragraphs[86]),
        S(paragraphs[88], 'plate-l', '8-4'),
        S(paragraphs[89], 'plate-l', '8-4'),
        S(paragraphs[90], 'plate-l', '8-4'),
        S(paragraphs[91], 'plate-l', '8-4', ['fulfillment']),
        S(paragraphs[92], 'plate-l', '8-4', ['fulfillment']),
        S(paragraphs[93], 'plate-l', '8-4', ['fulfillment']),
        S(paragraphs[94], 'plate-l', '8-4'),
    ]),
    dict(n=9, title='The package arrives at your home', steps=[
        S(paragraphs[96], 'portrait-l', '9-1'),
        S(paragraphs[97], 'portrait-l', '9-1'),
        S(paragraphs[98], 'portrait-l', '9-1'),
        S(paragraphs[100], 'portrait-l', '9-1', ['co2'], heading=paragraphs[99]),
        S(paragraphs[101], 'portrait-l', '9-1', ['co2']),
        S(paragraphs[102], 'portrait-l', '9-1', ['co2']),
        S(paragraphs[103], 'portrait-l', '9-1', ['co2']),
        S(paragraphs[105], 'portrait-l', '9-2', ['stat', 'packaging'], heading=paragraphs[104]),
        S(paragraphs[106], 'portrait-l', '9-2', ['stat', 'packaging']),
        S(paragraphs[107], 'portrait-l', '9-2', ['stat', 'packaging']),
        S(paragraphs[109], 'portrait-l', '9-2', heading=paragraphs[108]),
        S(paragraphs[110], 'portrait-l', '9-3'),
        S(paragraphs[111], 'portrait-l', '9-3'),
        S(paragraphs[112], 'portrait-l', '9-3'),
        S(paragraphs[113], 'portrait-l', '9-3', ['stat', 'returns']),
        S(paragraphs[114], 'portrait-l', '9-3', ['stat', 'returns']),
    ]),
    dict(n=10, title='The receipt', steps=[
        S(paragraphs[116], 'receipt-r', '10-1', ['receiptNotes', 1]),
        S(paragraphs[117], 'receipt-r', '10-1', ['receiptNotes', 1]),
        S(paragraphs[118], 'receipt-r', '10-2', ['receiptNotes', 2]),
        S(paragraphs[119], 'receipt-r', '10-2', ['receiptNotes', 2]),
        S(paragraphs[120], 'receipt-r', '10-2', ['payers']),
        S(paragraphs[121], 'receipt-r', '10-2', ['payers']),
        S(paragraphs[122], 'receipt-r', '10-3', ['losses']),
        S(paragraphs[123], 'receipt-r', '10-3', ['losses']),
        S(paragraphs[124], 'receipt-r', '10-3', ['losses']),
        S(paragraphs[125], 'receipt-r', '10-3', ['payers']),
        S(paragraphs[126], 'receipt-r', '10-3', ['payers']),
        S(paragraphs[127], 'receipt-r', '10-3', ['payers']),
        S(paragraphs[128], 'receipt-r', '10-4'),
        S(paragraphs[129], 'receipt-r', '10-4', ending=True),
    ]),
]


def step_html(scene, number, step):
    classes = ['step'] + (['step--flywheel'] if step.get('flywheel') else [])
    inner = []
    if step.get('heading'):
        inner.append(f'<h3>{html.escape(step["heading"], quote=False)}</h3>')
    p_class = ' class="ending-line"' if step.get('ending') else ''
    inner.append(f'<p{p_class}>{html.escape(step["text"], quote=False)}</p>')
    body = '\n            '.join(inner)
    return (f'        <div class="{" ".join(classes)}" data-scene="{scene}" data-step="{number}" data-layout="{step["layout"]}">\n'
            f'          <div class="step-text">\n            {body}\n          </div>\n        </div>')


def build_html():
    out = []
    for scene in SCENES:
        n = scene['n']
        section_class = 'scene scene--poster' if scene.get('poster') else 'scene'
        steps = '\n'.join(step_html(n, i + 1, s) for i, s in enumerate(scene['steps']))
        out.append(f'''      <!-- Scene {n} -->
      <section id="scene-{n}" class="{section_class}">
        <header class="scene-header">
          <h2>{html.escape(scene["title"], quote=False)}</h2>
        </header>
{steps}
      </section>''')
    return '\n\n'.join(out)


def build_map():
    rows = []
    for scene in SCENES:
        for i, s in enumerate(scene['steps']):
            key = f"{scene['n']}-{i + 1}"
            panel = json.dumps(s['panel']).replace('"', "'") if s['panel'] else 'null'
            rows.append(f"  '{key}': {{ layout: '{s['layout']}', stage: '{s['stage']}', panel: {panel} }}")
    return 'const story = {\n' + ',\n'.join(rows) + '\n};'


def replace_between(text, start, end, new):
    a = text.index(start) + len(start)
    b = text.index(end, a)
    return text[:a] + '\n' + new + '\n' + text[b:]


index = (ROOT / 'index.html').read_text()
index = replace_between(index, '<!-- STORY-STEPS: written by tools/build_story.py from content.md -->',
                        '      <!-- /STORY-STEPS -->', build_html())
index = re.sub(r'(<p class="subtitle">).*?(</p>)', lambda m: m.group(1) + html.escape(INTRO_SUBTITLE, quote=False) + m.group(2), index, count=1)
index = re.sub(r'(<p class="flywheel-caption">).*?(</p>)', lambda m: m.group(1) + html.escape(FLYWHEEL_CAPTION, quote=False) + m.group(2), index, count=1, flags=re.S)
(ROOT / 'index.html').write_text(index)

script = (ROOT / 'script.js').read_text()
script = replace_between(script, '// STORY-MAP: written by tools/build_story.py from content.md',
                         '// /STORY-MAP', build_map())
(ROOT / 'script.js').write_text(script)

print(f'{sum(len(s["steps"]) for s in SCENES)} steps written')

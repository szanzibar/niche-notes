import { writeFileSync } from 'node:fs'
import { SPECIES, VINES, vineSvg, tallSvg, tickSvg } from '../src/organic/plants.ts'

const out = process.argv[2]
if (!out) throw new Error('usage: plants.mjs <out.html>')

const MAIN = { pea: '#FF4F3B', glory: '#1A9E5C', pumpkin: '#FFD23F', redwood: '#2F6BFF', bamboo: '#8B3DFF', hollyhock: '#E0338A' }
const OTHERS = ['#2F6BFF', '#8B3DFF', '#FF9F85', '#5FE0BF']
const SEASONS = ['sprout', 'grow', 'bloom', 'autumn']
const DARK_INK = new Set(['#FFD23F', '#FF9F85', '#5FE0BF'])
const VINE_STEPS = [0, 10, 20, 35, 50, 65, 80, 95]
const TALL_STEPS = [0, 15, 30, 45, 62, 80, 92]
const TALLS = SPECIES.filter((s) => !VINES.has(s))
const VINE_LIST = SPECIES.filter((s) => VINES.has(s))

const url = (svg) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
const tint = (c) => `color-mix(in srgb, ${c} 12%, #fffdf8)`
const LOREM = Array(26).fill('Pick up fresh basil, ripe tomatoes, sourdough loaf, oats, coffee beans, olive oil, garlic, lemons and sparkling water.').join(' ')
const vineBox = (sp, step, w, seed, c, label) =>
  `<div class="card" style="background:${tint(c)}"><div class="lbl">${label}</div><div class="hdr" style="width:${w}px;background:${c};color:${DARK_INK.has(c) ? '#111' : '#fff'}"><div class="ttl">Saturday errands</div><img src="${url(vineSvg(sp, step, w, [40, w - 90], seed, c))}" style="width:${w}px;height:3.5rem"></div></div>`
const tallBox = (sp, step, w, h, seed, c, label) =>
  `<div class="card" style="background:${tint(c)}"><div class="lbl">${label}</div><div class="page" style="width:${150 + w}px;height:${h}px;background:${tint(c)}"><div class="txt" style="width:154px">${LOREM}</div><img src="${url(tallSvg(sp, step, w, h, seed, c))}" style="width:${w}px;height:${h}px"></div></div>`
const tickCell = (sp, season, sz) =>
  `<div class="tcell" style="background:${tint(MAIN[sp])}"><div class="tbox" style="width:${sz}px;height:${sz}px;border-radius:${Math.round(sz * 0.22)}px"><img src="${url(tickSvg(sp, season, MAIN[sp]))}" style="width:100%;height:100%"></div><span>${season}</span></div>`

const sections = ['<h2>Vines by step (450 and 556)</h2>']
for (const sp of VINE_LIST)
  for (const w of [450, 556])
    sections.push(`<h3>${sp} — width ${w}</h3><div class="row">${VINE_STEPS.map((st) => vineBox(sp, st, w, 'note-1:1', MAIN[sp], `step ${st}`)).join('')}</div>`)
sections.push('<h2>Vines at width 1200 in bloom (4 seeds)</h2>')
for (const sp of VINE_LIST)
  sections.push(`<h3>${sp}</h3><div class="col">${['seed-a:1', 'seed-b:2', 'seed-c:3', 'seed-d:4'].map((sd) => vineBox(sp, 65, 1200, sd, MAIN[sp], sd)).join('')}</div>`)
sections.push('<h2>Tall plants by step (42×560 and 58×980)</h2>')
for (const sp of TALLS)
  for (const [w, h] of [[42, 560], [58, 980]])
    sections.push(`<h3>${sp} — ${w}×${h}</h3><div class="row">${TALL_STEPS.map((st) => tallBox(sp, st, w, h, 'note-2:1', MAIN[sp], `step ${st}`)).join('')}</div>`)
sections.push('<h2>Season ticks (22px and 66px)</h2>')
for (const sz of [22, 66])
  sections.push(`<h3>${sz}px</h3><div class="tgrid">${SPECIES.map((sp) => `<div class="trow"><b>${sp}</b>${SEASONS.map((se) => tickCell(sp, se, sz)).join('')}</div>`).join('')}</div>`)
sections.push('<h2>Step 65 on 4 other colors</h2>')
for (const sp of VINE_LIST) sections.push(`<h3>${sp}</h3><div class="row">${OTHERS.map((c) => vineBox(sp, 65, 556, 'note-3:1', c, c)).join('')}</div>`)
for (const sp of TALLS) sections.push(`<h3>${sp}</h3><div class="row">${OTHERS.map((c) => tallBox(sp, 65, 42, 560, 'note-3:1', c, c)).join('')}</div>`)

const html = `<!doctype html><meta charset="utf-8"><title>Organic plants contact sheet</title><style>
body{margin:16px;font:13px/1.4 system-ui,sans-serif;color:#111;background:#f4f1ea}
h2{margin:28px 0 8px;border-bottom:2px solid #111;padding-bottom:4px}
h3{margin:14px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.05em}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}
.col{display:flex;flex-direction:column;gap:8px}
.card{padding:8px;border:1px solid #d5cfc4}
.lbl{font:600 11px/1.2 monospace;margin-bottom:4px;color:#444}
.hdr{position:relative;height:5rem;border:2px solid #111;box-sizing:border-box}
.ttl{height:2.75rem;display:flex;align-items:center;padding-left:40px;font:700 18px/1 system-ui,sans-serif}
.hdr img{position:absolute;left:0;bottom:0;display:block}
.page{position:relative;overflow:hidden;border:1px solid #111}
.txt{position:relative;z-index:1;padding:8px 0 8px 8px;box-sizing:border-box;font:13px/1.5 system-ui,sans-serif;text-align:justify}
.page img{position:absolute;right:0;bottom:0;z-index:0;display:block}
.tgrid{display:flex;flex-direction:column;gap:6px}
.trow{display:flex;align-items:center;gap:10px}
.trow b{width:78px;text-transform:capitalize}
.tcell{display:flex;align-items:center;gap:6px;padding:6px 10px;border:1px solid #d5cfc4}
.tbox{border:2px solid #27231f;display:flex;align-items:center;justify-content:center;background:#fffdf8;box-sizing:content-box}
</style>${sections.join('\n')}`

writeFileSync(out, html)

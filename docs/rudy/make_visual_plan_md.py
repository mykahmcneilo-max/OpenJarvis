"""Write docs/rudy/VISUAL-PLAN.md from docs/rudy/visual-plan.json (the single source).
Run: python docs/rudy/make_visual_plan_md.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
plan = json.loads((HERE / "visual-plan.json").read_text(encoding="utf-8"))
L = []
add = L.append

add("# RUDY visual master plan")
add("")
add(f"Generated from `docs/rudy/visual-plan.json` (updated {plan['updated']}). Edit the JSON, then re-run "
    "`python docs/rudy/make_visual_plan_md.py`. Visual page: `docs/rudy/VISUAL-PLAN.html`. "
    f"Renders: `docs/rudy/{plan['renderScript']}`.")
add("")
es = plan["endState"]
add(f"## End state: {es['title']}")
add("")
add(es["summary"])
add("")
add(f"![finished base]({es['render']})")
add("")
cin = plan.get("cinematic")
if cin:
    add("## The movie look")
    add("")
    add(f"Script: `docs/rudy/{cin['script']}`. Before: `{cin['before']}`, after: `{cin['after']}`.")
    add("")
    for i, r in enumerate(cin["recipe"], 1):
        add(f"{i}. {r}")
    add("")
    add("Hero shots: " + ", ".join(f"`{s['file']}` ({s['name']})" for s in cin["shots"]))
    add("")
    add(cin["next"])
    add("")
add("## A day with RUDY")
add("")
for d in plan["day"]:
    add(f"- **{d['time']}** {d['what']} _(pieces: {', '.join(d['pieces'])})_")
add("")
add("## Phases, in order")
add("")
for ph in plan["phases"]:
    add(f"### {ph['id']} {ph['name']} ({ph['status']})")
    add("")
    add(ph["goal"])
    add("")
    add(f"- **Builds:** {', '.join(ph['tickets'])}")
    add(f"- **Who:** {ph['who']}")
    add(f"- **Done when:** {ph['doneWhen']}")
    add("")
add("## Process")
add("")
for lane, title in (("art", "Art lane: sketch to 3D room in the app"), ("code", "Code lane: ticket to free bot to tests to commit")):
    add(f"### {title}")
    add("")
    add("| # | Step | Who | Where | Done when |")
    add("|---|---|---|---|---|")
    for i, s in enumerate(plan["process"][lane], 1):
        add(f"| {i} | {s['step']} | {s['who']} | `{s['where']}` | {s['done']} |")
    add("")
add("## Style rules")
add("")
for r in plan["style"]["rules"]:
    add(f"- {r}")
add("")
add("Palette: " + ", ".join(f"{k} `{v}`" for k, v in plan["style"]["palette"].items()))
add("")
add("## Pieces")
add("")
group = None
for p in plan["pieces"]:
    if p["group"] != group:
        group = p["group"]
        add(f"### {group}")
        add("")
    add(f"#### {p['name']} (`{p['id']}`, {p['status']})")
    add("")
    add(p["what"])
    add("")
    add(f"- **Sketch:** {', '.join(f'`{s}`' for s in p.get('sketch') or []) or 'none yet'}")
    add(f"- **Inspiration:** {', '.join(f'`{s}`' for s in p.get('inspiration') or []) or 'none yet'}")
    add(f"- **Blender render:** {('`' + p['render'] + '`') if p.get('render') else 'to do'}")
    for k, v in (p.get("spec") or {}).items():
        add(f"- **{k}:** {v}")
    if p.get("files"):
        add(f"- **Files:** {', '.join(f'`{f}`' for f in p['files'])}")
    add(f"- **Tickets:** {', '.join(p.get('tickets') or [])}")
    add("")

(HERE / "VISUAL-PLAN.md").write_text("\n".join(L), encoding="utf-8")
print("wrote", HERE / "VISUAL-PLAN.md", len(L), "lines")

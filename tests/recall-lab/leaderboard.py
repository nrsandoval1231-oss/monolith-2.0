"""Render a local, standalone leaderboard from aggregate receipts only."""
import json
import sys
from pathlib import Path

raw = json.loads(Path(sys.argv[1]).read_text())
def compact(node):
    if not isinstance(node, dict):
        return node
    return {k: compact(v) for k, v in node.items() if k not in {
        "hash", "resources", "executionMs", "retrievalMiss", "absent", "fragmented", "vsFirst", "commit"
    }}

raw = compact(raw)
print("""<!doctype html><html lang=en><meta charset=utf-8>
<meta name=viewport content="width=device-width, initial-scale=1">
<title>Monolith · Recall Lab 001</title>
<style>
body{margin:0;background:#faf8f3;color:#242827;font:15px system-ui}
main{max-width:1100px;margin:auto;padding:4vw}h1{font:normal clamp(34px,5vw,60px) Georgia;margin:.35em 0}
header{font-size:12px;letter-spacing:.18em;color:#306c5a;font-weight:700}
p{line-height:1.55;max-width:78ch}nav{display:flex;gap:18px;flex-wrap:wrap;margin:26px 0}
select{font:inherit;padding:8px;background:white;border:1px solid #aaa59b;border-radius:4px}
section{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap;font-variant-numeric:tabular-nums}
th,td{padding:10px;text-align:right;border-bottom:1px solid #d9d4c8}th{background:#eae6dd;font-weight:600}
th:first-child,td:first-child{text-align:left}td:first-child{font-weight:600}
tr:hover{background:#eee9de}.leader{background:#ddece4}small{color:#4a6358}strong{color:#22674b}
</style><main>
<header>MONOLITH &nbsp; / &nbsp; RECALL LAB 001</header>
<h1>Evidence delivery</h1>
<p>Compare all required messages delivered intact with all required conversations represented. Gains and losses are paired against control B. Each question counts once per metric.</p>
<nav><label>Partition <select id=partition><option value=all>Full run</option><option value=validation>Validation</option></select></label>
<label>Category <select id=category><option value=all>All categories</option></select></label>
<label>Sort by <select id=sort><option value=intact>Intact messages</option><option value=coverage>Conversations</option><option value=p95Ms>Fastest p95</option></select></label></nav>
<p id=counts></p>
<section><table><thead><tr><th>Selector</th><th>Intact</th><th>+ / − vs B</th><th>Coverage</th><th>+ / − vs B</th><th>p95 bytes</th><th>p95 ms</th><th>Gates</th></tr></thead><tbody></tbody></table></section>
<p>Both numeric gates require the complete benchmark, with at least 400 intact and 433 covered among 470 answerable questions. Abstentions are retained and excluded from both denominators. Timing includes shared preparation and ranking under concurrent load. A and B used the application path and have separate timing receipts.</p>
<p><small>Green highlights the recommended deterministic selector. Fusion was the predeclared primary. Evidence delivery alone cannot establish answer quality.</small></p>
</main><script>const data=""", json.dumps(raw,separators=(",",":")).replace("<","\\u003c"),""";
const el=id=>document.getElementById(id);
for(const key of Object.keys(data.categories))el("category").add(new Option(key,key));
function refresh(){
const full=el("partition").value==="all",cat=el("category").value,sort=el("sort").value;
const part=full?data:data.validation;
if(!part){el("counts").textContent="No validation partition";return}
const group=cat==="all"?part:part.categories[cat];
const body=document.querySelector("tbody");body.replaceChildren();
if(!group){el("counts").textContent="No cases";return}
el("counts").textContent=group.n+" questions · "+group.answerable+" answerable · "+(group.n-group.answerable)+" abstentions";
const delta=d=>"+"+d.gains+" / −"+d.losses;
const order=([,a],[,b])=>sort==="p95Ms"?(a.p95Ms??Infinity)-(b.p95Ms??Infinity):b[sort].total-a[sort].total;
for(const [name,s] of Object.entries(group.board).sort(order)){
 const r=body.insertRow();if(name==="intent")r.className="leader";
 const gate=full&&cat==="all"&&group.answerable===470?(s.intact.total>=400&&s.coverage.total>=433?"Pass":"Miss"):"—";
 const metric=d=>group.answerable?d.total+" / "+group.answerable:"—";
 for(const v of [name,metric(s.intact),delta(s.intact),metric(s.coverage),delta(s.coverage),s.p95Bytes?.toLocaleString()??"—",s.p95Ms?.toFixed(1)??"—",gate])r.insertCell().textContent=v;
}}
document.querySelectorAll("select").forEach(s=>s.onchange=refresh);refresh();
</script></html>""")

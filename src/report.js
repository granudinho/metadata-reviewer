import { QUESTIONS, TYPES, esc, fmtUtc, findingKey } from './util.js';

const css = `
body{font:11pt/1.5 Georgia,"Times New Roman",serif;color:#111;margin:0;padding:36px 44px;background:#fff}
h1{font-size:20pt;margin:0 0 4px}h2{font-size:14pt;margin:28px 0 8px;border-bottom:1.5px solid #111;padding-bottom:4px}
h3{font-size:11.5pt;margin:16px 0 6px}p{margin:6px 0}
.meta{color:#444;font-size:10pt}.small{font-size:9.5pt}.muted{color:#555}
table{width:100%;border-collapse:collapse;margin:6px 0 10px;font-size:9.5pt}
th,td{border:1px solid #bbb;padding:5px 7px;text-align:left;vertical-align:top}th{background:#f1f0ec}
.mono{font-family:Consolas,Menlo,monospace;font-size:8.5pt;word-break:break-all}
.q{border-left:3px solid #999;padding:2px 0 2px 10px;margin:8px 0}
.f{margin:4px 0 8px}.f b{display:block}
.box{border:1.5px solid #111;padding:10px 12px;margin:10px 0}
.flag{color:#a8261d;font-weight:bold}
.page{page-break-before:always}
.foot{margin-top:30px;font-size:9pt;color:#555;border-top:1px solid #bbb;padding-top:8px}
`;

function findingHtml(f, evName) {
  return `<div class="f"><b>${f.attention ? '<span class="flag">▲</span> ' : ''}${esc(f.title)}${evName ? ` <span class="muted small">(${esc(evName)})</span>` : ''}</b>
  <span class="small"><i>Observed:</i> ${esc(f.observed)}<br><i>Supports:</i> ${esc(f.supports)}<br><i>Does not show:</i> ${esc(f.limits)}</span></div>`;
}

export function buildReport(kase, { claimIds = [], includeEvidence = true } = {}) {
  const evById = Object.fromEntries(kase.evidence.map((e) => [e.id, e]));
  const claims = kase.claims.filter((c) => claimIds.includes(c.id));
  const m = kase.meta;
  let h = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(m.name)} — metadata review</title><style>${css}</style></head><body>`;
  h += `<h1>Metadata review: ${esc(m.name)}</h1><p class="meta">${[m.number && `Case no. ${esc(m.number)}`, m.court && esc(m.court), m.examiner && `Reviewer: ${esc(m.examiner)}`, `Generated ${esc(fmtUtc(new Date().toISOString()))}`].filter(Boolean).join(' · ')}</p>`;
  h += `<div class="box small">This report records the reasoning from specific metadata fields to specific propositions, organised by five questions: source, meaning, integrity, attribution and corroboration. It states what each field supports and where that support stops. It does not decide admissibility or weight. Prepared with Metadata Reviewer (prototype), offline.</div>`;

  h += `<h2>Evidence relied on</h2><table><tr><th>Exhibit</th><th>Type</th><th>SHA-256 at intake</th><th>Added</th><th>Collection</th></tr>`;
  for (const e of kase.evidence) {
    const c = e.collection || {};
    h += `<tr><td>${esc(e.label || e.name)}${e.label !== e.name ? `<br><span class="small muted">${esc(e.name)}</span>` : ''}</td><td>${esc(TYPES[e.type].label)}</td><td class="mono">${esc(e.sha256)}</td><td class="small">${esc(fmtUtc(e.addedAt))}</td>
      <td class="small">${[c.by && `By ${esc(c.by)}`, c.from && `from ${esc(c.from)}`, c.method && esc(c.method), c.when && esc(c.when)].filter(Boolean).join('; ') || '<span class="muted">Not recorded</span>'}${c.custody ? `<br><i>Custody:</i> ${esc(c.custody)}` : ''}</td></tr>`;
  }
  h += `</table>`;

  claims.forEach((c, idx) => {
    const v = c.versions[c.versions.length - 1];
    const linked = c.evidenceIds.map((id) => evById[id]).filter(Boolean);
    h += `<h2 ${idx > 0 ? 'class="page"' : ''}>Claim ${idx + 1}</h2><div class="box"><b>Proposition:</b> ${esc(c.proposition || 'Untitled')}</div>`;
    h += `<p class="small"><b>Fields and files relied on:</b> ${linked.map((e) => esc(e.label || e.name)).join(', ') || 'none linked'}</p>`;
    for (const q of QUESTIONS) {
      const picked = linked.flatMap((e) => (e.findings || []).filter((f) => f.q === q.key && c.picked[findingKey(e.id, f)]).map((f) => findingHtml(f, e.label || e.name)));
      let extra = '';
      if (q.key === 'attribution') {
        const L = c.links;
        const rows = [['File → device', L.file], ['Device → account', L.device], ['Account → person', L.account], ['Person → act', L.person]];
        extra = `<table><tr><th style="width:24%">Link</th><th>Evidence</th></tr>${rows.map(([k, v2]) => `<tr><td>${k}</td><td>${v2 ? esc(v2) : '<span class="flag">No supporting evidence recorded</span>'}</td></tr>`).join('')}</table>${c.competing ? `<p class="small"><i>Competing explanations:</i> ${esc(c.competing)}</p>` : ''}`;
      }
      if (q.key === 'corroboration' && c.corroborators.length) {
        extra = `<table><tr><th>Record</th><th>Independence</th><th>Effect</th></tr>${c.corroborators.map((r) => `<tr><td>${esc(r.text)}</td><td>${{ yes: 'Independent source', no: 'Same underlying source', unsure: 'Unclear' }[r.independent]}</td><td>${{ supports: 'Supports', challenges: 'Challenges', neutral: 'Unresolved' }[r.effect || 'supports']}</td></tr>`).join('')}</table>`;
      }
      const note = c.notes[q.key] ? `<p class="small"><i>Reviewer's note:</i> ${esc(c.notes[q.key])}</p>` : '';
      h += `<div class="q"><h3>${q.label}: ${q.ask}</h3>${picked.join('') || (extra || note ? '' : '<p class="small muted">Nothing recorded.</p>')}${extra}${note}</div>`;
    }
    if (v) {
      h += `<h3>Conclusion (version ${c.versions.length}, ${esc(fmtUtc(v.at))})</h3><div class="box"><p><b>Supports:</b> ${esc(v.supports)}</p>${v.limits ? `<p><b>Limits:</b> ${esc(v.limits)}</p>` : ''}${v.change ? `<p><b>Would change if:</b> ${esc(v.change)}</p>` : ''}</div>`;
      if (c.versions.length > 1) {
        h += `<h3>Revisions</h3><table><tr><th>Version</th><th>When</th><th>What changed</th><th>Supported conclusion</th></tr>${c.versions.map((x, i) => `<tr><td>v${i + 1}</td><td class="small">${esc(fmtUtc(x.at))}</td><td>${esc(x.reason)}</td><td>${esc(x.supports)}</td></tr>`).join('')}</table>`;
      }
    } else h += `<p class="flag">No conclusion recorded yet.</p>`;
  });

  const links = (kase.links || []).filter((l) => l.status === 'confirmed');
  if (links.length) {
    const IND = { yes: 'Independent sources', likely: 'Likely independent (to confirm)', unsure: 'Independence unclear', no: 'Same underlying source' };
    const nm = (id) => { const e = evById[id]; return e ? esc(e.label || e.name) : '?'; };
    h += `<h2>Connections between exhibits</h2><p class="small">Confirmed by the reviewer. Agreement between records from the same underlying source is not independent corroboration.</p><table><tr><th>Exhibits</th><th>Connection</th><th>Detail</th><th>Independence</th></tr>`;
    for (const l of links) h += `<tr><td>${nm(l.a)} ${l.relation === 'conflicts' ? '≠' : '↔'} ${nm(l.b)}</td><td>${esc(l.title)}${l.relation === 'conflicts' ? ' <span class="flag">(conflict)</span>' : ''}</td><td class="small">${esc(l.observed)}${l.limits ? `<br><i>Does not show:</i> ${esc(l.limits)}` : ''}${l.note ? `<br><i>Reviewer:</i> ${esc(l.note)}` : ''}</td><td class="small">${IND[l.independence] || ''}</td></tr>`;
    h += `</table>`;
  }

  if (includeEvidence) {
    h += `<h2 class="page">Findings by exhibit</h2>`;
    for (const e of kase.evidence) {
      h += `<h3>${esc(e.label || e.name)} <span class="muted small">(${esc(TYPES[e.type].label)})</span></h3>`;
      for (const q of QUESTIONS) {
        const list = (e.findings || []).filter((f) => f.q === q.key);
        if (list.length) h += `<div class="q"><b class="small">${q.label}</b>${list.map((f) => findingHtml(f)).join('')}</div>`;
      }
    }
  }
  const last = kase.history[kase.history.length - 1];
  h += `<div class="foot">Case history: ${kase.history.length} hash-chained entries; latest entry hash <span class="mono">${esc(last ? last.hash : '')}</span>. Method: five-question framework from “Beyond the Visible Record: A Practical Framework for Evaluating Metadata in Court.”</div></body></html>`;
  return h;
}

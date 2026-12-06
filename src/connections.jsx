import React, { useMemo, useState } from 'react';
import { TYPES, uid, now } from './util.js';

export const KIND = {
  time: 'Time', place: 'Place', device: 'Device', ip: 'IP address', name: 'Name', identical: 'Identical file',
  attachment: 'Attachment', derived: 'Copy', conflict: 'Conflict', manual: 'Linked by hand',
};
export const IND = {
  yes: { text: 'Independent sources', cls: 'green' },
  likely: { text: 'Likely independent, confirm', cls: 'blue' },
  unsure: { text: 'Independence unclear', cls: '' },
  no: { text: 'Same underlying source', cls: 'red' },
};
const REL = { agrees: { text: 'Agrees', color: 'var(--green)' }, conflicts: { text: 'Conflicts', color: 'var(--red)' }, derived: { text: 'Copy of', color: 'var(--muted)' } };

function TypeBadge({ type }) { return <span className={`type t-${type}`}>{(TYPES[type] || TYPES.other).abbr}</span>; }

// Group links by the pair of evidence they connect.
export function groupByPair(links) {
  const g = {};
  for (const l of links) { const k = [l.a, l.b].sort().join('|'); (g[k] = g[k] || []).push(l); }
  return Object.values(g);
}

// A small evidence map: exhibits around a circle, lines for connections.
function Graph({ evidence, links, focus, setFocus }) {
  const W = 720, H = 420, cx = W / 2, cy = H / 2, R = 160;
  const pos = Object.fromEntries(evidence.map((e, i) => {
    const a = (i / Math.max(evidence.length, 1)) * Math.PI * 2 - Math.PI / 2;
    return [e.id, { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), a }];
  }));
  const pairs = groupByPair(links);
  return (
    <svg viewBox={`-90 0 ${W + 180} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Map of connections between exhibits">
      {pairs.map((g) => {
        const A = pos[g[0].a], B = pos[g[0].b]; if (!A || !B) return null;
        const rel = g.some((l) => l.relation === 'conflicts') ? 'conflicts' : g.every((l) => l.relation === 'derived') ? 'derived' : 'agrees';
        const on = !focus || g[0].a === focus || g[0].b === focus;
        const confirmed = g.some((l) => l.status === 'confirmed');
        return <line key={g[0].a + g[0].b} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={REL[rel].color} strokeWidth={Math.min(1.5 + g.length * 1.2, 6)}
          strokeDasharray={rel === 'derived' ? '5 5' : confirmed ? '' : '2 4'} strokeLinecap="round" opacity={on ? 0.9 : 0.12} />;
      })}
      {evidence.map((e) => {
        const p = pos[e.id]; const on = !focus || focus === e.id || links.some((l) => (l.a === focus && l.b === e.id) || (l.b === focus && l.a === e.id));
        const right = Math.cos(p.a) >= 0; const name = (e.label || e.name);
        return (
          <g key={e.id} transform={`translate(${p.x},${p.y})`} style={{ cursor: 'pointer' }} opacity={on ? 1 : 0.35} onClick={() => setFocus(focus === e.id ? null : e.id)}>
            <circle r={focus === e.id ? 21 : 18} fill="var(--panel)" stroke="var(--ink)" strokeWidth={focus === e.id ? 2.5 : 1.5} />
            <text textAnchor="middle" dy="4" fontSize="11" fontWeight="700" fill="var(--ink)">{(TYPES[e.type] || TYPES.other).abbr}</text>
            <text x={right ? 27 : -27} dy="5" textAnchor={right ? 'start' : 'end'} fontSize="15" fill="var(--ink)">{name.length > 30 ? name.slice(0, 28) + '…' : name}</text>
          </g>
        );
      })}
    </svg>
  );
}

function PairCard({ group, kase, update, say, openEvidence }) {
  const a = kase.evidence.find((e) => e.id === group[0].a); const b = kase.evidence.find((e) => e.id === group[0].b);
  const [claimId, setClaimId] = useState('');
  if (!a || !b) return null;
  const kinds = [...new Set(group.filter((l) => l.relation === 'agrees').map((l) => l.kind))];
  const conflicts = group.filter((l) => l.relation === 'conflicts');
  const ind = group.some((l) => l.independence === 'no') ? 'no' : group.find((l) => l.userIndependence)?.userIndependence || group[0].independence;
  const status = group.every((l) => l.status === 'dismissed') ? 'dismissed' : group.some((l) => l.status === 'confirmed') ? 'confirmed' : 'suggested';
  const setLinks = (patch, action, detail) => update((k) => ({ ...k, links: k.links.map((l) => (group.some((g) => g.id === l.id) ? { ...l, ...patch } : l)) }), action, detail);
  const pair = `${a.label || a.name} ↔ ${b.label || b.name}`;
  const addToClaim = async () => {
    if (!claimId) return;
    const text = `${pair}: ${group.map((l) => l.title).join('; ')}`;
    const independent = ind === 'yes' ? 'yes' : ind === 'no' ? 'no' : 'unsure';
    const effect = conflicts.length ? 'challenges' : 'supports';
    await update((k) => ({ ...k, claims: k.claims.map((c) => (c.id !== claimId ? c : {
      ...c, evidenceIds: [...new Set([...c.evidenceIds, a.id, b.id])],
      corroborators: [...c.corroborators, { id: uid(), text, independent, effect, linkIds: group.map((l) => l.id) }], updatedAt: now(),
    })) }), 'Connection added to claim', pair);
    say('Added to the claim\'s corroboration');
  };
  return (
    <div className="card" style={{ marginBottom: 12, opacity: status === 'dismissed' ? 0.6 : 1 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div className="row" style={{ gap: 8 }}>
          <button className="row btn sm" onClick={() => openEvidence(a.id)}><TypeBadge type={a.type} />{a.label || a.name}</button>
          <span className="muted" aria-hidden="true">{conflicts.length ? '≠' : group.every((l) => l.relation === 'derived') ? '⇢' : '↔'}</span>
          <button className="row btn sm" onClick={() => openEvidence(b.id)}><TypeBadge type={b.type} />{b.label || b.name}</button>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {status === 'confirmed' && <span className="chip green">Confirmed</span>}
          {status === 'dismissed' && <span className="chip">Dismissed</span>}
          <span className={`chip ${IND[ind].cls}`}>{IND[ind].text}</span>
        </div>
      </div>
      <div className="row" style={{ gap: 6, margin: '12px 0 6px' }}>
        {kinds.length > 1 && <span className="chip blue">{kinds.length} kinds of agreement</span>}
        {group.map((l) => <span key={l.id} className={`chip ${l.relation === 'conflicts' ? 'red' : ''}`}>{KIND[l.kind] || l.kind}</span>)}
      </div>
      {group.map((l) => (
        <div key={l.id} className="finding" style={{ marginBottom: 8, borderLeftColor: REL[l.relation].color }}>
          <h4>{l.title}{!l.auto && <span className="chip">By hand</span>}</h4>
          <dl><dt>Observed</dt><dd>{l.observed}</dd>{l.supports && <><dt>Supports</dt><dd>{l.supports}</dd></>}{l.limits && <><dt>Does not show</dt><dd>{l.limits}</dd></>}</dl>
        </div>
      ))}
      <p className="small muted" style={{ margin: '4px 0 10px' }}>{group.find((l) => l.independenceWhy)?.independenceWhy}</p>
      <label className="f" style={{ marginBottom: 10 }}><span>Your explanation</span>
        <textarea defaultValue={group[0].note || ''} placeholder="How do these two records relate to the claim? Why are they (or aren't they) independent?" style={{ minHeight: 56 }}
          onBlur={(e) => { if (e.target.value !== (group[0].note || '')) setLinks({ note: e.target.value }, 'Connection note edited', pair); }} /></label>
      <div className="row">
        {status !== 'confirmed' && <button className="btn sm primary" onClick={() => setLinks({ status: 'confirmed' }, 'Connection confirmed', pair)}>Confirm</button>}
        {status !== 'dismissed' && <button className="btn sm" onClick={() => setLinks({ status: 'dismissed' }, 'Connection dismissed', pair)}>Dismiss</button>}
        {status !== 'suggested' && <button className="btn sm" onClick={() => setLinks({ status: 'suggested' }, 'Connection reopened', pair)}>Undo</button>}
        {ind !== 'no' && <select value={ind} onChange={(e) => setLinks({ userIndependence: e.target.value, independence: e.target.value }, 'Independence set', `${pair}: ${IND[e.target.value].text}`)} style={{ width: 230 }}>
          <option value="yes">Independent sources</option><option value="likely">Likely independent, confirm</option><option value="unsure">Independence unclear</option><option value="no">Same underlying source</option></select>}
        {kase.claims.length > 0 && <>
          <select value={claimId} onChange={(e) => setClaimId(e.target.value)} style={{ width: 230 }}><option value="">Add to a claim…</option>{kase.claims.map((c) => <option key={c.id} value={c.id}>{(c.proposition || 'Untitled claim').slice(0, 50)}</option>)}</select>
          <button className="btn sm" disabled={!claimId} onClick={addToClaim}>Add</button></>}
        {!group[0].auto && <button className="btn sm danger" onClick={() => update((k) => ({ ...k, links: k.links.filter((l) => !group.some((g) => g.id === l.id)) }), 'Connection deleted', pair)}>Delete</button>}
      </div>
    </div>
  );
}

function ManualLink({ kase, update, onDone, say }) {
  const [f, setF] = useState({ a: '', b: '', relation: 'agrees', independence: 'unsure', title: '', observed: '' });
  const ok = f.a && f.b && f.a !== f.b && f.title.trim() && f.observed.trim();
  const save = async () => {
    const A = kase.evidence.find((e) => e.id === f.a), B = kase.evidence.find((e) => e.id === f.b);
    const link = { id: uid(), key: `manual|${uid()}`, kind: f.relation === 'conflicts' ? 'conflict' : 'manual', relation: f.relation, a: f.a, b: f.b, auto: false, status: 'confirmed',
      title: f.title.trim(), observed: f.observed.trim(), supports: '', limits: '', independence: f.independence, userIndependence: f.independence,
      independenceWhy: 'Independence set by the reviewer.', note: '', createdAt: now() };
    await update((k) => ({ ...k, links: [...(k.links || []), link] }), 'Connection linked by hand', `${A.label || A.name} ↔ ${B.label || B.name}: ${link.title}`);
    say('Connection added'); onDone();
  };
  const opt = kase.evidence.map((e) => <option key={e.id} value={e.id}>{e.label || e.name}</option>);
  return (
    <div className="modalbg" onClick={(e) => e.target === e.currentTarget && onDone()}>
      <div className="modal" style={{ width: 'min(640px,100%)' }} role="dialog" aria-label="Link evidence by hand">
        <h2 style={{ marginBottom: 6 }}>Link evidence by hand</h2>
        <p className="small muted" style={{ marginTop: 0 }}>For connections the tool can't see, such as a photo showing the same car described in a contract.</p>
        <div className="grid g2">
          <label className="f"><span>First exhibit</span><select value={f.a} onChange={(e) => setF({ ...f, a: e.target.value })}><option value="">Choose…</option>{opt}</select></label>
          <label className="f"><span>Second exhibit</span><select value={f.b} onChange={(e) => setF({ ...f, b: e.target.value })}><option value="">Choose…</option>{opt}</select></label>
          <label className="f"><span>Relationship</span><select value={f.relation} onChange={(e) => setF({ ...f, relation: e.target.value })}><option value="agrees">They agree</option><option value="conflicts">They conflict</option><option value="derived">One is derived from the other</option></select></label>
          <label className="f"><span>Independence</span><select value={f.independence} onChange={(e) => setF({ ...f, independence: e.target.value })}><option value="yes">Independent sources</option><option value="unsure">Unclear</option><option value="no">Same underlying source</option></select></label>
        </div>
        <label className="f"><span>Short title</span><input type="text" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Photo shows the vehicle named in the contract" /></label>
        <label className="f"><span>Explanation</span><textarea value={f.observed} onChange={(e) => setF({ ...f, observed: e.target.value })} placeholder="What in each record matches or conflicts, and what that does and does not show." /></label>
        {f.a && f.a === f.b && <p className="small" style={{ color: 'var(--red)' }}>Choose two different exhibits.</p>}
        <div className="row"><button className="btn primary" disabled={!ok} onClick={save}>Add connection</button><button className="btn" onClick={onDone}>Cancel</button></div>
      </div>
    </div>
  );
}

export function Connections({ kase, update, say, openEvidence }) {
  const [focus, setFocus] = useState(null);
  const [show, setShow] = useState('active');
  const [adding, setAdding] = useState(false);
  const links = kase.links || [];
  const filtered = links.filter((l) => (show === 'active' ? l.status !== 'dismissed' : show === 'all' ? true : l.status === show) && (!focus || l.a === focus || l.b === focus));
  const groups = useMemo(() => groupByPair(filtered).sort((x, y) => (y.some((l) => l.relation === 'conflicts') - x.some((l) => l.relation === 'conflicts')) || (y.length - x.length)), [filtered]);
  const counts = { suggested: links.filter((l) => l.status === 'suggested').length, confirmed: links.filter((l) => l.status === 'confirmed').length, dismissed: links.filter((l) => l.status === 'dismissed').length };
  const focusEv = kase.evidence.find((e) => e.id === focus);
  return (
    <>
      <div className="top"><div><h1>Connections</h1><p>Where two exhibits agree or conflict, and whether they are truly separate sources. A copy agreeing with its original is not corroboration.</p></div>
        <button className="btn primary" onClick={() => setAdding(true)} disabled={kase.evidence.length < 2}>Link evidence by hand</button></div>
      {!links.length && <div className="card"><p style={{ margin: 0 }}>{kase.evidence.length < 2 ? 'Add at least two pieces of evidence to look for connections.' : 'No connections detected yet. You can still link evidence by hand.'}</p></div>}
      {links.length > 0 && (
        <div className="card">
          <div style={{ maxWidth: 900, margin: '0 auto' }}><Graph evidence={kase.evidence} links={links.filter((l) => l.status !== 'dismissed')} focus={focus} setFocus={setFocus} /></div>
          <div className="row small muted" style={{ gap: 14, marginTop: 6, justifyContent: 'center' }}>
            <span><svg width="26" height="8"><line x1="1" y1="4" x2="25" y2="4" stroke="var(--green)" strokeWidth="3" /></svg> confirmed agreement</span>
            <span><svg width="26" height="8"><line x1="1" y1="4" x2="25" y2="4" stroke="var(--green)" strokeWidth="3" strokeDasharray="2 4" strokeLinecap="round" /></svg> suggested</span>
            <span><svg width="26" height="8"><line x1="1" y1="4" x2="25" y2="4" stroke="var(--red)" strokeWidth="3" /></svg> conflict</span>
            <span><svg width="26" height="8"><line x1="1" y1="4" x2="25" y2="4" stroke="var(--muted)" strokeWidth="3" strokeDasharray="5 5" /></svg> copy</span>
            <span>Thicker lines mean more kinds of agreement. Click an exhibit to focus on it.</span>
          </div>
          <details style={{ marginTop: 12 }}>
            <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>How connections are found</summary>
            <dl className="kv small" style={{ marginTop: 10 }}>
              <dt>Time</dt><dd>Events from different exhibits within 15 minutes, using only times whose clock and zone are known.</dd>
              <dt>Place</dt><dd>GPS positions within 250 metres.</dd>
              <dt>Device</dt><dd>Same camera serial number or model.</dd>
              <dt>IP address</dt><dd>The same address in email routes and network logs.</dd>
              <dt>Names</dt><dd>Authors, companies and senders that match.</dd>
              <dt>Copies</dt><dd>Identical files, email attachments, and photos sharing one original capture.</dd>
            </dl>
            <p className="small muted" style={{ marginBottom: 0 }}>Every suggestion is a lead, not a conclusion. Confirm or dismiss it, and say whether the two records are independent.</p>
          </details>
        </div>
      )}
      {links.length > 0 && (
        <div className="row" style={{ margin: '18px 0 12px' }}>
          {[['active', `Active (${counts.suggested + counts.confirmed})`], ['suggested', `Suggested (${counts.suggested})`], ['confirmed', `Confirmed (${counts.confirmed})`], ['dismissed', `Dismissed (${counts.dismissed})`]].map(([k, l]) =>
            <button key={k} className={`chip ${show === k ? 'blue' : ''}`} style={{ cursor: 'pointer', padding: '6px 12px' }} onClick={() => setShow(k)}>{l}</button>)}
          {focusEv && <span className="chip">Showing {focusEv.label || focusEv.name} <button className="btn sm" style={{ minHeight: 0, padding: '0 6px', border: 0 }} onClick={() => setFocus(null)} aria-label="Clear focus">×</button></span>}
        </div>
      )}
      {groups.map((g) => <PairCard key={g.map((l) => l.id).join()} group={g} kase={kase} update={update} say={say} openEvidence={openEvidence} />)}
      {links.length > 0 && !groups.length && <p className="muted">Nothing in this view.</p>}
      {adding && <ManualLink kase={kase} update={update} say={say} onDone={() => setAdding(false)} />}
    </>
  );
}

// Compact list for one exhibit (used in the inspector).
export function EvidenceConnections({ ev, kase, openEvidence, setView }) {
  const links = (kase.links || []).filter((l) => (l.a === ev.id || l.b === ev.id) && l.status !== 'dismissed');
  if (!links.length) return <p className="muted">No connections to other exhibits yet.</p>;
  return (
    <>
      {groupByPair(links).map((g) => {
        const otherId = g[0].a === ev.id ? g[0].b : g[0].a; const o = kase.evidence.find((e) => e.id === otherId);
        if (!o) return null;
        return <div key={otherId} className="pick" style={{ cursor: 'pointer' }} onClick={() => openEvidence(o.id)}>
          <TypeBadge type={o.type} /><div><b className="small">{o.label || o.name}</b>
            <div className="row" style={{ gap: 6, marginTop: 4 }}>{g.map((l) => <span key={l.id} className={`chip ${l.relation === 'conflicts' ? 'red' : l.status === 'confirmed' ? 'green' : ''}`}>{l.title}</span>)}</div>
            <div className="small muted" style={{ marginTop: 4 }}>{IND[g.some((l) => l.independence === 'no') ? 'no' : g[0].independence].text}</div></div></div>;
      })}
      <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setView('connections')}>Open all connections</button>
    </>
  );
}

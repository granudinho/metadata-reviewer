import React, { useEffect, useMemo, useState } from 'react';
import { QUESTIONS, TYPES, fmtTime, fmtUtc, fmtSize, emptyClaim, findingKey, now, uid } from './util.js';
import { buildReport } from './report.js';
import { EvidenceConnections, groupByPair, IND } from './connections.jsx';

const api = window.mr;

export function TypeBadge({ type }) { return <span className={`type t-${type}`}>{(TYPES[type] || TYPES.other).abbr}</span>; }

function DropZone({ addEvidence, compact }) {
  const [over, setOver] = useState(false);
  return (
    <div className={`drop ${over ? 'over' : ''}`} style={compact ? { padding: 16 } : null}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); addEvidence([...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean)); }}>
      <b>Drop evidence files here</b> <span className="muted">or</span>{' '}
      <button className="btn sm primary" onClick={async () => addEvidence(await api.pickEvidence())}>Choose files…</button>
      {!compact && <p className="small muted" style={{ margin: '10px 0 0' }}>Photos, Word/Excel/PowerPoint, PDF, email (.eml), network logs (.log, .csv, .json) and any other file. Originals are only read, never changed; each is fingerprinted with SHA-256 on intake.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Dashboard
export function Dashboard({ kase, addEvidence, openEvidence, setView, update, say }) {
  const counts = {};
  kase.evidence.forEach((e) => (counts[e.type] = (counts[e.type] || 0) + 1));
  const attention = kase.evidence.flatMap((e) => (e.findings || []).filter((f) => f.attention).map((f) => ({ ...f, ev: e })));
  const [verify, setVerify] = useState(null);
  const stale = kase.claims.filter((c) => c.versions.length && kase.evidence.some((e) => e.addedAt > c.versions[c.versions.length - 1].at));

  const verifyAll = async () => {
    setVerify({ running: true });
    const res = [];
    for (const e of kase.evidence) { const h = await api.verifyHash(e.path); res.push({ e, status: h == null ? 'missing' : h === e.sha256 ? 'match' : 'changed' }); }
    setVerify({ res });
    const bad = res.filter((r) => r.status !== 'match').length;
    await update((k) => k, 'Integrity check', `${res.length - bad} of ${res.length} files match their intake hash`);
    say(bad ? `${bad} file(s) missing or changed` : 'All files match their intake fingerprints');
  };

  return (
    <>
      <div className="top"><div><h1>{kase.meta.name}</h1><p>{[kase.meta.number, kase.meta.court, kase.meta.examiner && `Reviewer: ${kase.meta.examiner}`].filter(Boolean).join(' · ')}</p></div>
        <div className="row"><button className="btn" onClick={verifyAll} disabled={!kase.evidence.length}>Verify all fingerprints</button><button className="btn primary" onClick={() => setView('claims')}>New claim</button></div></div>
      {stale.length > 0 && <div className="banner warn"><span>New evidence was added after {stale.length} claim conclusion{stale.length > 1 ? 's were' : ' was'} written. Reassess the affected questions.</span><button className="btn sm" onClick={() => setView('claims')}>Open claims</button></div>}
      {verify && verify.res && (
        <div className={`banner ${verify.res.every((r) => r.status === 'match') ? 'ok' : 'err'}`}>
          {verify.res.every((r) => r.status === 'match') ? `All ${verify.res.length} files match the fingerprints taken at intake.` : verify.res.filter((r) => r.status !== 'match').map((r) => `${r.e.name}: ${r.status === 'missing' ? 'file not found at its original location' : 'contents changed since intake'}`).join(' · ')}
        </div>
      )}
      <div className="tiles" style={{ marginBottom: 18 }}>
        {Object.keys(TYPES).filter((t) => counts[t]).map((t) => (
          <button key={t} className="tile" onClick={() => setView('evidence')}><div className="row" style={{ justifyContent: 'space-between' }}><span className="n">{counts[t]}</span><TypeBadge type={t} /></div><div className="l">{TYPES[t].label}{counts[t] > 1 ? 's' : ''}</div></button>
        ))}
        <button className={`tile ${attention.length ? 'alert' : ''}`} onClick={() => setView('evidence')}><div className="n">{attention.length}</div><div className="l">Findings needing attention</div></button>
        <button className="tile" onClick={() => setView('connections')}><div className="n">{groupByPair((kase.links || []).filter((l) => l.status !== 'dismissed')).length}</div><div className="l">Connected pairs of exhibits</div></button>
        <button className="tile" onClick={() => setView('claims')}><div className="n">{kase.claims.length}</div><div className="l">Claims under review</div></button>
      </div>
      <DropZone addEvidence={addEvidence} />
      <div className="grid g2" style={{ marginTop: 18 }}>
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Needs attention</h2>
          {!attention.length && <p className="muted">Nothing flagged yet. Add evidence to see findings.</p>}
          {attention.slice(0, 8).map((f, i) => (
            <div key={i} className="pick" style={{ cursor: 'pointer' }} onClick={() => openEvidence(f.ev.id)}>
              <TypeBadge type={f.ev.type} /><div><b className="small">{f.title}</b><div className="small muted break">{f.ev.name} · {f.q}</div></div>
            </div>
          ))}
          {attention.length > 8 && <p className="small muted">and {attention.length - 8} more in the evidence list.</p>}
        </div>
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Claims</h2>
          {!kase.claims.length && <p className="muted">No claims yet. A claim is the specific proposition the evidence is offered to support, for example “this photo places the phone at the dealership at 5:30 PM.”</p>}
          {kase.claims.map((c) => {
            const v = c.versions[c.versions.length - 1];
            return <div key={c.id} className="pick" style={{ cursor: 'pointer' }} onClick={() => setView('claims')}>
              <span className={`chip ${v ? 'green' : ''}`}>{v ? `v${c.versions.length}` : 'Draft'}</span><div><b className="small">{c.proposition || 'Untitled claim'}</b><div className="small muted">{c.evidenceIds.length} evidence item(s){v ? ` · concluded ${fmtTime(v.at)}` : ''}</div></div></div>;
          })}
          {kase.caseFindings && kase.caseFindings.length > 0 && <><h3 style={{ margin: '16px 0 6px' }}>Across the case</h3>{kase.caseFindings.map((f, i) => <p key={i} className="small" style={{ margin: '4px 0' }}><b>{f.title}:</b> {f.observed}. <span className="muted">{f.limits}</span></p>)}</>}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Evidence list
export function EvidenceList({ kase, addEvidence, openEvidence }) {
  const [q, setQ] = useState(''); const [type, setType] = useState('all');
  const list = kase.evidence.filter((e) => (type === 'all' || e.type === type) && (`${e.name} ${e.label} ${e.sha256}`).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="top"><div><h1>Evidence</h1><p>{kase.evidence.length} item(s). Select one to inspect it with the tools for its type.</p></div></div>
      <DropZone addEvidence={addEvidence} compact />
      <div className="row" style={{ margin: '16px 0' }}>
        <input type="search" placeholder="Search by name or hash" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
        <select value={type} onChange={(e) => setType(e.target.value)} style={{ maxWidth: 220 }}>
          <option value="all">All types</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th style={{ width: 50 }}></th><th>Name</th><th>Type</th><th>Size</th><th>Added</th><th>Attention</th><th>SHA-256</th></tr></thead>
          <tbody>
            {!list.length && <tr><td colSpan={7} className="muted">No evidence matches.</td></tr>}
            {list.map((e) => {
              const att = (e.findings || []).filter((f) => f.attention).length;
              return <tr key={e.id} className="click" onClick={() => openEvidence(e.id)}>
                <td><TypeBadge type={e.type} /></td><td className="break"><b>{e.label || e.name}</b>{e.label !== e.name && <div className="small muted">{e.name}</div>}</td>
                <td className="nowrap">{TYPES[e.type].label}</td><td className="nowrap">{fmtSize(e.fs.size)}</td><td className="nowrap small">{fmtTime(e.addedAt)}</td>
                <td>{att ? <span className="chip red">{att}</span> : <span className="chip">0</span>}</td><td className="mono">{e.sha256.slice(0, 16)}…</td></tr>;
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Inspector
export function FindingCard({ f, children }) {
  return (
    <div className={`finding ${f.attention ? 'att' : ''}`}>
      <h4>{f.title}{f.attention && <span className="chip red">Needs attention</span>}</h4>
      <dl><dt>Observed</dt><dd>{f.observed}</dd><dt>Supports</dt><dd>{f.supports}</dd><dt>Does not show</dt><dd>{f.limits}</dd></dl>
      {children}
    </div>
  );
}
function Findings({ findings }) {
  return QUESTIONS.map((q) => {
    const list = findings.filter((f) => f.q === q.key);
    return <section key={q.key}>
      <div className="qhead"><i className={`qdot q-${q.key}`} /><h3>{q.label}</h3><span className="muted small">{q.ask}</span></div>
      {!list.length && <p className="small muted" style={{ margin: '0 0 8px' }}>{q.key === 'attribution' || q.key === 'corroboration' ? 'Mostly a human question: answer it in a claim, using other evidence in the case.' : 'No automatic findings for this file.'}</p>}
      {list.map((f, i) => <FindingCard key={i} f={f} />)}
    </section>;
  });
}

export function Inspector({ ev, kase, update, setView, thumbs, say, openEvidence }) {
  const [tab, setTab] = useState('findings');
  const [thumb, setThumb] = useState(thumbs.current[ev.id] || null);
  const [hashState, setHashState] = useState(null);
  useEffect(() => {
    let live = true;
    setTab('findings'); setHashState(null);
    setThumb(thumbs.current[ev.id] || null);
    if (ev.type === 'photo' && !thumbs.current[ev.id]) {
      api.analyze([ev.path]).then(([r]) => { if (live && r && r.thumb && r.sha256 === ev.sha256) { thumbs.current[ev.id] = r.thumb; setThumb(r.thumb); } });
    }
    return () => { live = false; };
  }, [ev.id]);

  const toolTab = { photo: 'Photo tools', document: 'Document tools', pdf: 'PDF tools', email: 'Email headers', network: 'Log explorer' }[ev.type];
  const setField = (patch, action) => update((k) => ({ ...k, evidence: k.evidence.map((e) => (e.id === ev.id ? { ...e, ...patch } : e)) }), action, action ? `${ev.name}` : undefined);
  const check = async () => { const h = await api.verifyHash(ev.path); setHashState(h == null ? 'missing' : h === ev.sha256 ? 'match' : 'changed'); };

  return (
    <>
      <button className="btn sm" onClick={() => setView('evidence')} style={{ marginBottom: 14 }}>← All evidence</button>
      <div className="inspect-head">
        <TypeBadge type={ev.type} />
        <div style={{ flex: 1 }}>
          <h1 className="break">{ev.label || ev.name}</h1>
          <p className="muted small break" style={{ margin: '4px 0 0' }}>{TYPES[ev.type].label} · {fmtSize(ev.fs.size)} · added {fmtTime(ev.addedAt)} · {ev.path}</p>
          <p className="mono small break" style={{ margin: '4px 0 0' }}>SHA-256 {ev.sha256}</p>
        </div>
        <div className="row"><button className="btn sm" onClick={check}>Verify fingerprint</button></div>
      </div>
      {hashState && <div className={`banner ${hashState === 'match' ? 'ok' : 'err'}`} style={{ marginTop: 12 }}>{hashState === 'match' ? 'The file on disk still matches the fingerprint taken at intake.' : hashState === 'missing' ? 'The file is no longer at its original location.' : 'The file on disk has changed since intake.'}</div>}
      <div className="tabs">
        {[['findings', 'Five-question findings'], toolTab && ['tool', toolTab], ['links', `Connections (${groupByPair((kase.links || []).filter((l) => (l.a === ev.id || l.b === ev.id) && l.status !== 'dismissed')).length})`], ['fs', 'File system'], ['raw', 'All metadata'], ['notes', 'Collection & notes']].filter(Boolean).map(([k, l]) =>
          <button key={k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'findings' && <Findings findings={ev.findings || []} />}
      {tab === 'tool' && ev.type === 'photo' && <PhotoTool ev={ev} thumb={thumb} say={say} />}
      {tab === 'tool' && ev.type === 'document' && <DocTool ev={ev} />}
      {tab === 'tool' && ev.type === 'pdf' && <PdfTool ev={ev} />}
      {tab === 'tool' && ev.type === 'email' && <EmailTool ev={ev} />}
      {tab === 'tool' && ev.type === 'network' && <LogTool ev={ev} />}
      {tab === 'links' && <EvidenceConnections ev={ev} kase={kase} openEvidence={openEvidence} setView={setView} />}
      {tab === 'fs' && <FsTool ev={ev} />}
      {tab === 'raw' && <RawTool ev={ev} />}
      {tab === 'notes' && <NotesTool ev={ev} setField={setField} />}
    </>
  );
}

function Copy({ text, say }) {
  return <button className="btn sm" onClick={() => { navigator.clipboard.writeText(text).then(() => say && say('Copied')); }}>Copy</button>;
}

function PhotoTool({ ev, thumb, say }) {
  const x = ev.exif || {};
  const times = [
    ['DateTimeOriginal', 'When the camera says the picture was taken', x.DateTimeOriginal], ['OffsetTimeOriginal', 'Time-zone offset for that capture time', x.OffsetTimeOriginal],
    ['CreateDate', 'When the image was stored as digital data (digitized)', x.CreateDate], ['ModifyDate', 'When a program last saved the file', x.ModifyDate],
    ['GPSDateTime', 'GPS satellite time of the location fix (UTC)', x.GPSDateTime], ['FileModifyDate', 'File system modified time (this copy)', x.FileModifyDate],
  ];
  const hasGps = x.GPSLatitude != null && x.GPSLongitude != null;
  const coord = hasGps ? `${Number(x.GPSLatitude).toFixed(6)}, ${Number(x.GPSLongitude).toFixed(6)}` : null;
  return (
    <div className="preview">
      <div>{thumb ? <img src={thumb} alt={`Preview of ${ev.name}`} /> : <div className="card muted">No preview for this format (or the original file is no longer available). Metadata is still shown.</div>}</div>
      <div>
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Device</h3>
          <dl className="kv"><dt>Make / model</dt><dd>{[x.Make, x.Model].filter(Boolean).join(' ') || '—'}</dd><dt>Lens</dt><dd>{x.LensModel || '—'}</dd><dt>Software</dt><dd>{x.Software || '—'}</dd>
            <dt>Serial number</dt><dd>{x.SerialNumber || x.BodySerialNumber || '—'}</dd><dt>Image size</dt><dd>{x.ImageWidth && `${x.ImageWidth} × ${x.ImageHeight}`}</dd>
            <dt>Exposure</dt><dd>{[x.ExposureTime && `${x.ExposureTime}s`, x.FNumber && `f/${x.FNumber}`, x.ISO && `ISO ${x.ISO}`, x.FocalLength].filter(Boolean).join(' · ') || '—'}</dd></dl>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Location</h3>
          {hasGps ? <><dl className="kv"><dt>Coordinates</dt><dd className="mono">{coord}</dd><dt>Altitude</dt><dd>{x.GPSAltitude ?? '—'}</dd><dt>Stated accuracy</dt><dd>{x.GPSHPositioningError ?? 'not recorded'}</dd></dl>
            <div className="row" style={{ marginTop: 10 }}><Copy text={coord} say={say} /><span className="small muted">Paste into a map yourself; the app never sends coordinates anywhere.</span></div></>
            : <p className="muted small">No GPS fields. Location is often turned off or stripped by messaging and social media apps; absence is not evidence of tampering.</p>}
        </div>
      </div>
      <div className="card" style={{ gridColumn: '1 / -1' }}>
        <h3 style={{ marginBottom: 10 }}>Time fields side by side</h3>
        <table><thead><tr><th>Field</th><th>What it records</th><th>Value</th></tr></thead>
          <tbody>{times.map(([k, d, v]) => <tr key={k}><td className="mono">{k}</td><td className="small">{d}</td><td className="mono">{v ?? <span className="muted">not present</span>}</td></tr>)}</tbody></table>
      </div>
    </div>
  );
}

function DocTool({ ev }) {
  const s = ev.specific; if (!s) return <p className="muted">{ev.specificError || 'No document properties found.'}</p>;
  const p = s.props;
  const rows = [['Title', p.title], ['Creator (author)', p.creator], ['Last modified by', p.lastModifiedBy], ['Created (internal)', p.created], ['Modified (internal)', p.modified], ['Last printed', p.lastPrinted],
    ['Revision number', p.revision], ['Total editing time', p.totalTime && `${p.totalTime} min`], ['Application', [p.application, p.appVersion].filter(Boolean).join(' ')], ['Template', p.template], ['Company', p.company], ['Manager', p.manager], ['Pages / words', [p.pages, p.words].filter(Boolean).join(' / ')]];
  return (
    <div className="grid g2">
      <div className="card"><h3 style={{ marginBottom: 10 }}>Document properties</h3><dl className="kv">{rows.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v || '—'}</dd></React.Fragment>)}</dl></div>
      <div className="card"><h3 style={{ marginBottom: 10 }}>Revision traces inside the file</h3>
        <dl className="kv"><dt>Tracked changes</dt><dd>{s.trackedChanges}</dd><dt>Comments</dt><dd>{s.comments}</dd><dt>Editing-session IDs</dt><dd>{s.rsidCount}</dd><dt>Macros</dt><dd>{s.hasMacros ? 'Yes' : 'No'}</dd><dt>Package parts</dt><dd>{s.partCount}</dd></dl>
        {s.customProps.length > 0 && <><h3 style={{ margin: '14px 0 6px' }}>Custom properties</h3><dl className="kv">{s.customProps.map((c) => <React.Fragment key={c.name}><dt>{c.name}</dt><dd>{c.value}</dd></React.Fragment>)}</dl></>}
        <p className="small muted" style={{ marginTop: 12 }}>Names and dates here are written by the application from its own settings and clock. They describe the file, not a verified person.</p>
      </div>
    </div>
  );
}

function PdfTool({ ev }) {
  const s = ev.specific; if (!s) return <p className="muted">{ev.specificError || 'Could not read the PDF structure.'}</p>;
  const i = s.info || {}; const keys = Object.keys(i);
  const revs = Math.max(...keys.map((k) => i[k].length), 1);
  return (
    <>
      <div className="banner warn"><span>{s.incrementalSaves ? `This PDF has ${s.incrementalSaves + 1} saved revisions. Each column below is what that revision recorded.` : 'One saved revision.'}</span></div>
      <div className="tablewrap"><table>
        <thead><tr><th>Field</th>{Array.from({ length: revs }, (_, r) => <th key={r}>Revision {r + 1}</th>)}</tr></thead>
        <tbody>{keys.map((k) => <tr key={k}><td><b>{k}</b></td>{Array.from({ length: revs }, (_, r) => {
          const v = i[k][r]; const changed = r > 0 && v !== undefined && v !== i[k][r - 1];
          return <td key={r} className="break" style={changed ? { background: 'var(--amber-bg)' } : null}>{v ?? <span className="muted">—</span>}</td>;
        })}</tr>)}</tbody></table></div>
      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card"><h3 style={{ marginBottom: 10 }}>Structure</h3><dl className="kv"><dt>PDF version</dt><dd>{s.version}</dd><dt>End-of-file markers</dt><dd>{s.eofCount}</dd><dt>Digital signature</dt><dd>{s.hasSignature ? 'Present (not validated here)' : 'None'}</dd><dt>JavaScript</dt><dd>{s.hasJavaScript ? 'Present' : 'None'}</dd><dt>Encrypted</dt><dd>{s.encrypted ? 'Yes' : 'No'}</dd></dl></div>
        <div className="card"><h3 style={{ marginBottom: 10 }}>XMP metadata</h3>{Object.keys(s.xmp).length ? <dl className="kv">{Object.entries(s.xmp).filter(([k]) => k !== 'history').map(([k, v]) => <React.Fragment key={k}><dt className="mono">{k}</dt><dd className="break">{v}</dd></React.Fragment>)}</dl> : <p className="muted small">No XMP packet.</p>}
          {s.xmp.history && <ul className="small">{s.xmp.history.map((h, n) => <li key={n}>{h.action} at {h.when}</li>)}</ul>}</div>
      </div>
    </>
  );
}

function EmailTool({ ev }) {
  const s = ev.specific; if (!s) return <p className="muted">{ev.specificError || 'Could not parse the message.'}</p>;
  const hops = [...s.received].reverse();
  return (
    <div className="grid g2">
      <div className="card"><h3 style={{ marginBottom: 4 }}>Written by the sender's software</h3><p className="small muted" style={{ marginTop: 0 }}>Any of these can be set to anything by the sender.</p>
        <dl className="kv"><dt>From</dt><dd>{s.from}</dd><dt>To</dt><dd>{s.to}</dd>{s.cc && <><dt>Cc</dt><dd>{s.cc}</dd></>}<dt>Subject</dt><dd>{s.subject}</dd><dt>Date header</dt><dd>{s.rawDate ? s.rawDate.replace(/^Date:\s*/i, '') : '—'}<div className="small muted">{fmtUtc(s.date)}</div></dd>
          <dt>Message-ID</dt><dd className="mono break">{s.messageId}</dd>{s.inReplyTo && <><dt>In-Reply-To</dt><dd className="mono break">{s.inReplyTo}</dd></>}<dt>Mail client</dt><dd>{s.xMailer || '—'}</dd><dt>Return-Path</dt><dd className="break">{s.returnPath || '—'}</dd></dl>
        {s.attachments.length > 0 && <><h3 style={{ margin: '14px 0 6px' }}>Attachments</h3>{s.attachments.map((a, i) => <p key={i} className="small break" style={{ margin: '2px 0' }}>{a.filename} · {fmtSize(a.size)} · <span className="mono">{a.sha256.slice(0, 20)}…</span></p>)}</>}
      </div>
      <div className="card"><h3 style={{ marginBottom: 4 }}>Route added by mail servers</h3><p className="small muted" style={{ marginTop: 0 }}>Oldest hop first. Trust the hops added by servers you can vouch for, usually the recipient's own provider at the end.</p>
        <ol className="hops">{hops.map((h, i) => <li key={i}><b className="small">Hop {i + 1} · {h.date ? fmtUtc(h.date) : h.rawDate || 'no time'}</b><div className="small muted break">{h.text}</div>
          {i > 0 && hops[i - 1].date && h.date && <div className="small">+{((Date.parse(h.date) - Date.parse(hops[i - 1].date)) / 1000).toFixed(0)} s after previous hop</div>}</li>)}</ol>
        <h3 style={{ margin: '10px 0 6px' }}>Authentication</h3>{s.auth.length ? s.auth.map((a, i) => <p key={i} className="small mono break">{a}</p>) : <p className="small muted">No authentication results recorded.</p>}
      </div>
    </div>
  );
}

function LogTool({ ev }) {
  const s = ev.specific; const [q, setQ] = useState(''); const [ip, setIp] = useState('');
  if (!s) return <p className="muted">{ev.specificError || 'Could not parse the log.'}</p>;
  const rows = s.rows.filter((r) => (!q || r.raw.toLowerCase().includes(q.toLowerCase())) && (!ip || r.ips.includes(ip)));
  return (
    <>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="card"><div className="small muted">Entries</div><div style={{ fontSize: 26, fontWeight: 600 }}>{s.totalLines}</div><div className="small muted">{s.format.toUpperCase()}{s.hosts.length ? ` · ${s.hosts.join(', ')}` : ''}</div></div>
        <div className="card"><div className="small muted">Time basis</div><div style={{ fontWeight: 600 }}>{s.withZone}/{s.withTime} timestamps carry a time zone</div><div className="small muted">{Object.entries(s.timeKinds).map(([k, n]) => `${n} ${k}`).join(', ')}</div></div>
        <div className="card"><div className="small muted">Range (UTC)</div><div className="small"><b>{s.first ? fmtUtc(s.first) : 'Cannot compute'}</b>{s.last && <> to <b>{fmtUtc(s.last)}</b></>}</div>{s.duplicateLines > 0 && <div className="small" style={{ color: 'var(--red)' }}>{s.duplicateLines} forwarded copies detected</div>}</div>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <input type="search" placeholder="Filter entries" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
        <select value={ip} onChange={(e) => setIp(e.target.value)} style={{ maxWidth: 260 }}><option value="">All IP addresses</option>{s.ips.map((i) => <option key={i.ip} value={i.ip}>{i.ip} ({i.count}{i.private ? ', private' : ''})</option>)}</select>
        <span className="small muted">{rows.length} shown</span>
      </div>
      <div className="tablewrap tall"><table>
        <thead><tr><th>#</th><th>Time as written</th><th>UTC</th><th>Entry</th></tr></thead>
        <tbody>{rows.slice(0, 1000).map((r) => <tr key={r.n}><td className="mono">{r.n}</td><td className="mono nowrap">{r.time ? r.time.raw : '—'}</td>
          <td className="mono nowrap">{r.time && r.time.iso ? fmtUtc(r.time.iso) : <span className="muted">zone unknown</span>}</td><td className="mono break">{r.raw}</td></tr>)}</tbody></table></div>
      <p className="small muted">An IP address identifies a connection or network, which can be shared or translated. Record the logging configuration and retention in Collection & notes.</p>
    </>
  );
}

function FsTool({ ev }) {
  const t = ev.fs;
  return (
    <div className="card">
      <h3 style={{ marginBottom: 10 }}>File system times for this copy</h3>
      <table><thead><tr><th>Time</th><th>Value</th><th>What it usually means</th></tr></thead><tbody>
        <tr><td>Created</td><td className="mono">{fmtUtc(t.created)}</td><td className="small">When this copy appeared on volume {ev.volume}. Copying usually resets it.</td></tr>
        <tr><td>Modified</td><td className="mono">{fmtUtc(t.modified)}</td><td className="small">Last time the contents were written. Usually kept when copying.</td></tr>
        <tr><td>Accessed</td><td className="mono">{fmtUtc(t.accessed)}</td><td className="small">Approximate last read. NTFS may lag up to an hour or not update it at all.</td></tr>
        <tr><td>Metadata changed</td><td className="mono">{fmtUtc(t.changed)}</td><td className="small">Last change to the file's record (rename, permissions). Platform-dependent.</td></tr>
      </tbody></table>
      <p className="small muted">Read when the file was added: {fmtTime(ev.addedAt)}. File system times can be changed by software and describe this copy, not the original event.</p>
    </div>
  );
}

function RawTool({ ev }) {
  const [q, setQ] = useState('');
  const entries = Object.entries(ev.exif || {}).filter(([k, v]) => `${k} ${v}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a[0].localeCompare(b[0]));
  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}><input type="search" placeholder="Search all metadata fields" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360 }} /><span className="small muted">{entries.length} fields read by ExifTool</span></div>
      {ev.exifError && <div className="banner err">{ev.exifError}</div>}
      <div className="tablewrap tall"><table><thead><tr><th>Field</th><th>Value</th></tr></thead>
        <tbody>{entries.map(([k, v]) => <tr key={k}><td className="mono">{k}</td><td className="mono break">{String(v)}</td></tr>)}</tbody></table></div>
    </>
  );
}

function NotesTool({ ev, setField }) {
  const [c, setC] = useState(ev.collection || {}); const [label, setLabel] = useState(ev.label || ev.name); const [notes, setNotes] = useState(ev.notes || '');
  const dirty = JSON.stringify(c) !== JSON.stringify(ev.collection || {}) || label !== ev.label || notes !== ev.notes;
  return (
    <div className="card" style={{ maxWidth: 820 }}>
      <h3 style={{ marginBottom: 4 }}>Collection record (integrity)</h3>
      <p className="small muted" style={{ marginTop: 0 }}>How the evidence was obtained matters as much as the file. These answers feed the integrity question in claims and reports.</p>
      <div className="grid g2">
        <label className="f"><span>Exhibit label</span><input type="text" value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        <label className="f"><span>Collected by</span><input type="text" value={c.by || ''} onChange={(e) => setC({ ...c, by: e.target.value })} /></label>
        <label className="f"><span>Collected from</span><input type="text" value={c.from || ''} onChange={(e) => setC({ ...c, from: e.target.value })} placeholder="Device, account, provider production…" /></label>
        <label className="f"><span>Method and tool</span><input type="text" value={c.method || ''} onChange={(e) => setC({ ...c, method: e.target.value })} placeholder="Forensic image, export, screenshot, copy…" /></label>
        <label className="f"><span>When collected</span><input type="text" value={c.when || ''} onChange={(e) => setC({ ...c, when: e.target.value })} /></label>
      </div>
      <label className="f"><span>Chain of custody and known gaps</span><textarea value={c.custody || ''} onChange={(e) => setC({ ...c, custody: e.target.value })} /></label>
      <label className="f"><span>Notes</span><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <button className="btn primary" disabled={!dirty} onClick={() => setField({ collection: c, label, notes }, 'Collection record updated')}>Save record</button>
    </div>
  );
}

// ---------------------------------------------------------------- Claims
export function Claims({ kase, update, openEvidence, say }) {
  const [activeId, setActiveId] = useState(kase.claims[0] ? kase.claims[0].id : null);
  const active = kase.claims.find((c) => c.id === activeId);
  const create = async () => { const c = emptyClaim(); await update((k) => ({ ...k, claims: [...k.claims, c] }), 'Claim created', ''); setActiveId(c.id); };
  return (
    <>
      <div className="top"><div><h1>Claims</h1><p>Start from the proposition, then test it against each of the five questions.</p></div><button className="btn primary" onClick={create}>New claim</button></div>
      {!kase.claims.length && <div className="card"><p style={{ marginTop: 0 }}>A claim is the precise proposition an exhibit is offered to support. “This is an accurate copy of the file collected” and “the defendant created this file” are different claims, and each gets its own analysis.</p><button className="btn primary" onClick={create}>Write the first claim</button></div>}
      {kase.claims.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px,260px) minmax(0,1fr)', gap: 18 }}>
          <div>{kase.claims.map((c) => <button key={c.id} className={`nav ${c.id === activeId ? 'on' : ''}`} onClick={() => setActiveId(c.id)} style={{ alignItems: 'flex-start' }}>
            <span className="break">{c.proposition || 'Untitled claim'}</span><span className="count">{c.versions.length ? `v${c.versions.length}` : 'draft'}</span></button>)}</div>
          {active && <ClaimEditor key={active.id} claim={active} kase={kase} update={update} openEvidence={openEvidence} say={say} />}
        </div>
      )}
    </>
  );
}

function ClaimEditor({ claim, kase, update, openEvidence, say }) {
  const [c, setC] = useState(claim);
  const [reason, setReason] = useState('');
  const dirty = JSON.stringify(c) !== JSON.stringify(claim);
  const linked = kase.evidence.filter((e) => c.evidenceIds.includes(e.id));
  const last = c.versions[c.versions.length - 1];
  const newSince = last ? kase.evidence.filter((e) => e.addedAt > last.at) : [];
  const set = (patch) => setC((p) => ({ ...p, ...patch, updatedAt: now() }));
  const save = async () => { await update((k) => ({ ...k, claims: k.claims.map((x) => (x.id === c.id ? c : x)) }), 'Claim edited', c.proposition.slice(0, 120)); say('Claim saved'); };
  const conclude = async () => {
    if (!c.draft.supports.trim()) return say('Write what the evidence supports first');
    if (last && !reason.trim()) return say('Say what changed since the last conclusion');
    const v = { at: now(), reason: last ? reason.trim() : 'First conclusion', ...c.draft, evidenceIds: [...c.evidenceIds] };
    const next = { ...c, versions: [...c.versions, v] };
    setC(next); setReason('');
    await update((k) => ({ ...k, claims: k.claims.map((x) => (x.id === c.id ? next : x)) }), last ? 'Conclusion revised' : 'Conclusion recorded', `${c.proposition.slice(0, 100)} (v${next.versions.length})`);
    say(`Conclusion v${next.versions.length} recorded`);
  };
  const remove = async () => { await update((k) => ({ ...k, claims: k.claims.filter((x) => x.id !== c.id) }), 'Claim deleted', c.proposition.slice(0, 120)); };

  return (
    <div>
      {newSince.length > 0 && <div className="banner warn">New evidence since conclusion v{c.versions.length}: {newSince.map((e) => e.name).join(', ')}. Link it if relevant, revisit the affected questions, and record a revised conclusion.</div>}
      <div className="card">
        <label className="f"><span>Proposition</span><textarea value={c.proposition} onChange={(e) => set({ proposition: e.target.value })} placeholder="e.g. Photo IMG_4471 shows the phone was at the dealership at about 5:30 PM on May 14, 2019." style={{ minHeight: 60 }} /></label>
        <span className="small" style={{ fontWeight: 600 }}>Evidence relied on</span>
        <div className="row" style={{ marginTop: 6 }}>
          {kase.evidence.map((e) => {
            const on = c.evidenceIds.includes(e.id);
            return <button key={e.id} className={`chip ${on ? 'blue' : ''}`} style={{ cursor: 'pointer', padding: '5px 11px' }} onClick={() => setC((p) => ({ ...p, updatedAt: now(), evidenceIds: p.evidenceIds.includes(e.id) ? p.evidenceIds.filter((x) => x !== e.id) : [...p.evidenceIds, e.id] }))}>{on ? '✓ ' : '+ '}{e.label || e.name}</button>;
          })}
          {!kase.evidence.length && <span className="muted small">Add evidence first.</span>}
        </div>
      </div>

      {QUESTIONS.map((q) => {
        const findings = linked.flatMap((e) => (e.findings || []).filter((f) => f.q === q.key).map((f) => ({ f, e })));
        return (
          <div key={q.key} className="qblock" style={{ marginTop: 14 }}>
            <header><i className={`qdot q-${q.key}`} /><div><h3>{q.label}</h3><p>{q.ask}</p></div></header>
            <div>
              {findings.length > 0 && <p className="small muted" style={{ marginTop: 0 }}>Tick the findings that bear on this proposition. Ticked findings appear in the report.</p>}
              {findings.map(({ f, e }) => {
                const key = findingKey(e.id, f);
                return <label key={key} className="pick"><input type="checkbox" checked={!!c.picked[key]} onChange={(ev) => set({ picked: { ...c.picked, [key]: ev.target.checked } })} />
                  <div><b className="small">{f.title}</b> <span className="small muted">· <a href="#" onClick={(ev) => { ev.preventDefault(); openEvidence(e.id); }}>{e.label || e.name}</a></span>
                    <div className="small">{f.observed}</div><div className="small muted">Does not show: {f.limits}</div></div></label>;
              })}
              {q.key === 'attribution' && (
                <div style={{ marginTop: 8 }}>
                  <p className="small" style={{ marginTop: 0 }}>Separate each link in the chain. Leave a link blank if nothing in the record supports it.</p>
                  <div className="grid g2">
                    {[['file', 'File → device', 'What shows this file came from this device?'], ['device', 'Device → account', 'What ties the device to the account?'], ['account', 'Account → person', 'What shows who used the account at the time?'], ['person', 'Person → act', 'What links that person to the specific act?']].map(([k, l, ph]) =>
                      <label key={k} className="f"><span>{l}</span><textarea value={c.links[k]} onChange={(e) => set({ links: { ...c.links, [k]: e.target.value } })} placeholder={ph} style={{ minHeight: 60 }} /></label>)}
                  </div>
                  <label className="f"><span>Competing explanations supported by the record</span><textarea value={c.competing} onChange={(e) => set({ competing: e.target.value })} placeholder="Shared access, inherited properties, automated processes, another user…" /></label>
                </div>
              )}
              {q.key === 'corroboration' && (
                <div style={{ marginTop: 8 }}>
                  <p className="small" style={{ marginTop: 0 }}>List other records that test the inference. Two tools showing the same underlying value are one source, not two.</p>
                  {(() => {
                    const used = new Set(c.corroborators.flatMap((r) => r.linkIds || []));
                    const sugg = groupByPair((kase.links || []).filter((l) => l.status !== 'dismissed' && c.evidenceIds.includes(l.a) && c.evidenceIds.includes(l.b) && !used.has(l.id)));
                    const near = groupByPair((kase.links || []).filter((l) => l.status !== 'dismissed' && (c.evidenceIds.includes(l.a) !== c.evidenceIds.includes(l.b)) && !used.has(l.id)));
                    const name = (id) => { const e = kase.evidence.find((x) => x.id === id); return e ? e.label || e.name : '?'; };
                    const addGroup = (g) => {
                      const ind = g.some((l) => l.independence === 'no') ? 'no' : g[0].independence === 'yes' ? 'yes' : 'unsure';
                      set({ evidenceIds: [...new Set([...c.evidenceIds, g[0].a, g[0].b])], corroborators: [...c.corroborators, { id: uid(), text: `${name(g[0].a)} ↔ ${name(g[0].b)}: ${g.map((l) => l.title).join('; ')}`, independent: ind, effect: g.some((l) => l.relation === 'conflicts') ? 'challenges' : 'supports', linkIds: g.map((l) => l.id) }] });
                    };
                    if (!sugg.length && !near.length) return null;
                    return <div style={{ marginBottom: 12 }}>
                      {sugg.length > 0 && <p className="small" style={{ margin: '0 0 6px', fontWeight: 600 }}>Connections between this claim's evidence</p>}
                      {sugg.map((g) => <div key={g[0].id} className="pick"><div style={{ flex: 1 }}><b className="small">{name(g[0].a)} ↔ {name(g[0].b)}</b><div className="small">{g.map((l) => l.title).join('; ')}</div><div className="small muted">{IND[g.some((l) => l.independence === 'no') ? 'no' : g[0].independence].text}</div></div><button className="btn sm" onClick={() => addGroup(g)}>Add</button></div>)}
                      {near.length > 0 && <p className="small" style={{ margin: '10px 0 6px', fontWeight: 600 }}>Other exhibits connected to this claim's evidence</p>}
                      {near.slice(0, 6).map((g) => <div key={g[0].id} className="pick"><div style={{ flex: 1 }}><b className="small">{name(g[0].a)} ↔ {name(g[0].b)}</b><div className="small">{g.map((l) => l.title).join('; ')}</div></div><button className="btn sm" onClick={() => addGroup(g)}>Add with exhibit</button></div>)}
                    </div>;
                  })()}
                  {c.corroborators.map((r) => (
                    <div key={r.id} className="row" style={{ marginBottom: 8, alignItems: 'flex-start' }}>
                      <input type="text" value={r.text} onChange={(e) => set({ corroborators: c.corroborators.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)) })} style={{ flex: 1 }} placeholder="e.g. Dealer's door-entry log shows a visitor at 5:24 PM" />
                      <select value={r.independent} onChange={(e) => set({ corroborators: c.corroborators.map((x) => (x.id === r.id ? { ...x, independent: e.target.value } : x)) })} style={{ width: 190 }}>
                        <option value="yes">Independent source</option><option value="no">Same underlying source</option><option value="unsure">Independence unclear</option></select>
                      <select value={r.effect || 'supports'} onChange={(e) => set({ corroborators: c.corroborators.map((x) => (x.id === r.id ? { ...x, effect: e.target.value } : x)) })} style={{ width: 150 }}>
                        <option value="supports">Supports</option><option value="challenges">Challenges</option><option value="neutral">Unresolved</option></select>
                      <button className="btn sm danger" onClick={() => set({ corroborators: c.corroborators.filter((x) => x.id !== r.id) })}>Remove</button>
                    </div>
                  ))}
                  <button className="btn sm" onClick={() => set({ corroborators: [...c.corroborators, { id: uid(), text: '', independent: 'unsure', effect: 'supports' }] })}>+ Add a record</button>
                </div>
              )}
              <label className="f" style={{ marginTop: 12, marginBottom: 0 }}><span>Your notes on {q.label.toLowerCase()}</span><textarea value={c.notes[q.key]} onChange={(e) => set({ notes: { ...c.notes, [q.key]: e.target.value } })} style={{ minHeight: 56 }} /></label>
            </div>
          </div>
        );
      })}

      <div className="qblock" style={{ marginTop: 14 }}>
        <header><i className="qdot" style={{ background: 'var(--green)' }} /><div><h3>Conclusion</h3><p>No broader than the elements above justify.</p></div></header>
        <div>
          <label className="f"><span>What the evidence supports</span><textarea value={c.draft.supports} onChange={(e) => set({ draft: { ...c.draft, supports: e.target.value } })} placeholder="e.g. The metadata supports that an iPhone 12 recorded this image at the stated coordinates at 22:31 UTC (5:31 PM CDT)." /></label>
          <label className="f"><span>Limits</span><textarea value={c.draft.limits} onChange={(e) => set({ draft: { ...c.draft, limits: e.target.value } })} placeholder="e.g. It does not identify who was holding the phone." /></label>
          <label className="f"><span>What would change this conclusion</span><textarea value={c.draft.change} onChange={(e) => set({ draft: { ...c.draft, change: e.target.value } })} placeholder="e.g. A native file showing the time is an export time; independent records placing the phone elsewhere." /></label>
          {last && <label className="f"><span>What changed since v{c.versions.length}</span><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Native file obtained; offset verified" /></label>}
          <div className="row"><button className="btn primary" onClick={conclude}>{last ? `Record revised conclusion (v${c.versions.length + 1})` : 'Record conclusion'}</button>
            <button className="btn" disabled={!dirty} onClick={save}>Save draft</button><button className="btn danger" onClick={remove}>Delete claim</button>{dirty && <span className="small muted">Unsaved edits</span>}</div>
          {c.versions.length > 0 && <><h3 style={{ margin: '18px 0 4px' }}>Conclusion history</h3>
            {[...c.versions].reverse().map((v, i) => <div key={v.at} className={`version ${i === 0 ? 'cur' : ''}`}><b className="small">v{c.versions.length - i} · {fmtTime(v.at)}</b> <span className="small muted">· {v.reason}</span>
              <div className="small"><b>Supports:</b> {v.supports}</div>{v.limits && <div className="small"><b>Limits:</b> {v.limits}</div>}{v.change && <div className="small"><b>Would change if:</b> {v.change}</div>}</div>)}</>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Timeline
export function Timeline({ kase, openEvidence }) {
  const [events, setEvents] = useState([]); const [hideFs, setHideFs] = useState(true);
  useEffect(() => { api.timeline(kase.evidence).then(setEvents); }, [kase.evidence]);
  const shown = events.filter((e) => !hideFs || e.basis !== 'file system');
  return (
    <>
      <div className="top"><div><h1>Timeline</h1><p>Every time value in the case, with the clock that produced it. Unresolved differences stay visible as uncertainty.</p></div>
        <label className="row small"><input type="checkbox" checked={hideFs} onChange={(e) => setHideFs(e.target.checked)} /> Hide file system times of the copies</label></div>
      <div className="tablewrap"><table>
        <thead><tr><th>When</th><th>Event</th><th>Clock / basis</th><th>Evidence</th></tr></thead>
        <tbody>{!shown.length && <tr><td colSpan={4} className="muted">No time values yet.</td></tr>}
          {shown.map((t, i) => <tr key={i} className="click" onClick={() => openEvidence(t.evidenceId)}>
            <td className="mono nowrap">{/no offset|\(/.test(t.when) || isNaN(Date.parse(t.when)) ? t.when : fmtUtc(t.when)}</td><td>{t.label}</td>
            <td>{/unknown|no offset/.test(t.basis + t.when) ? <span className="chip red">{t.basis}</span> : <span className="chip">{t.basis}</span>}</td><td className="break">{t.name}</td></tr>)}</tbody></table></div>
      <p className="small muted">Times are shown in UTC where the zone is known. A time marked “zone unknown” is placed by its wall-clock reading and may belong elsewhere in the sequence.</p>
    </>
  );
}

// ---------------------------------------------------------------- History
export function History({ kase }) {
  const [state, setState] = useState(null);
  const verify = async () => {
    let prev = 'GENESIS';
    for (let i = 0; i < kase.history.length; i++) {
      const h = kase.history[i];
      const calc = await api.hashText(JSON.stringify([h.at, h.action, h.detail, h.prev]));
      if (h.prev !== prev || calc !== h.hash) return setState({ ok: false, at: i });
      prev = h.hash;
    }
    setState({ ok: true });
  };
  return (
    <>
      <div className="top"><div><h1>Case history</h1><p>An append-only record. Each entry includes the fingerprint of the one before it, so editing or removing an earlier entry is detectable.</p></div><button className="btn" onClick={verify}>Verify the chain</button></div>
      {state && <div className={`banner ${state.ok ? 'ok' : 'err'}`}>{state.ok ? `All ${kase.history.length} entries link correctly.` : `The chain breaks at entry ${state.at + 1}. The history was altered after that point was written.`}</div>}
      <div className="tablewrap"><table><thead><tr><th>#</th><th>When</th><th>Action</th><th>Detail</th><th>Entry hash</th></tr></thead>
        <tbody>{[...kase.history].reverse().map((h, i) => <tr key={h.hash}><td className="mono">{kase.history.length - i}</td><td className="nowrap small">{fmtTime(h.at)}</td><td>{h.action}</td><td className="small break">{h.detail}</td><td className="mono">{h.hash.slice(0, 12)}…</td></tr>)}</tbody></table></div>
    </>
  );
}

// ---------------------------------------------------------------- Report
export function ReportView({ kase, say, update }) {
  const [sel, setSel] = useState(() => kase.claims.map((c) => c.id));
  const [incEvidence, setIncEvidence] = useState(true);
  const html = useMemo(() => buildReport(kase, { claimIds: sel, includeEvidence: incEvidence }), [kase, sel, incEvidence]);
  const exp = async () => {
    const f = await api.exportReport(html, `${(kase.meta.name || 'case').replace(/[^\w\- ]+/g, '').trim()} report.pdf`);
    if (f) { await update((k) => k, 'Report exported', f.split(/[\\/]/).pop()); say('Report exported'); }
  };
  return (
    <>
      <div className="top"><div><h1>Report</h1><p>A court-ready summary of each claim, with the five-question record and every file's fingerprint.</p></div><button className="btn primary" onClick={exp}>Export PDF or HTML…</button></div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row">{kase.claims.map((c) => <label key={c.id} className="row small"><input type="checkbox" checked={sel.includes(c.id)} onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((x) => x !== c.id))} />{c.proposition.slice(0, 60) || 'Untitled claim'}</label>)}
          <label className="row small"><input type="checkbox" checked={incEvidence} onChange={(e) => setIncEvidence(e.target.checked)} />Include all findings for each exhibit</label></div>
        {!kase.claims.length && <p className="small muted" style={{ margin: 0 }}>No claims yet: the report will list the evidence and its findings.</p>}
      </div>
      <iframe className="report" title="Report preview" srcDoc={html} sandbox="" />
    </>
  );
}

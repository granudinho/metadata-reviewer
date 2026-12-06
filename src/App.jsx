import React, { useCallback, useEffect, useRef, useState } from 'react';
import { now, uid } from './util.js';
import { Dashboard, EvidenceList, Inspector, Claims, Timeline, History, ReportView } from './views.jsx';
import { Connections } from './connections.jsx';

const api = window.mr;
const IDLE_LOCK_MIN = 15;

// Merge freshly detected connections with the user's decisions on earlier ones.
export async function refreshConnections(k) {
  const detected = await window.mr.connections(k.evidence);
  const prev = Object.fromEntries((k.links || []).map((l) => [l.key, l]));
  const auto = detected.map((d) => (prev[d.key] ? { ...d, id: prev[d.key].id, status: prev[d.key].status, note: prev[d.key].note, independence: prev[d.key].userIndependence || d.independence, userIndependence: prev[d.key].userIndependence } : { ...d, id: uid(), status: 'suggested', note: '' }));
  const manual = (k.links || []).filter((l) => !l.auto && l.a && k.evidence.some((e) => e.id === l.a) && k.evidence.some((e) => e.id === l.b));
  return { ...k, links: [...auto, ...manual] };
}

function strip(ev) { const { thumb, ...rest } = ev; return rest; } // previews are re-read from disk, never stored

export default function App() {
  const [kase, setKase] = useState(null);
  const [file, setFile] = useState(null);
  const [pass, setPass] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState('dashboard');
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(null);
  const [lockedFile, setLockedFile] = useState(null);
  const thumbs = useRef({});

  const say = useCallback((t) => { setToast(t); setTimeout(() => setToast(null), 3200); }, []);

  // Append a hash-chained history entry. Each entry's hash covers the previous hash,
  // so editing or deleting an earlier entry breaks the chain visibly.
  const log = useCallback(async (k, action, detail) => {
    const prev = k.history.length ? k.history[k.history.length - 1].hash : 'GENESIS';
    const entry = { at: now(), action, detail, prev };
    entry.hash = await api.hashText(JSON.stringify([entry.at, entry.action, entry.detail, entry.prev]));
    return { ...k, history: [...k.history, entry] };
  }, []);

  const update = useCallback(async (fn, action, detail) => {
    let next = fn(kase);
    if (action) next = await log(next, action, detail);
    setKase(next); setDirty(true);
    return next;
  }, [kase, log]);

  const addEvidence = useCallback(async (paths) => {
    if (!paths.length) return;
    setBusy(`Reading ${paths.length} file${paths.length > 1 ? 's' : ''}…`);
    try {
      const results = await api.analyze(paths);
      let k = kase; const added = [];
      for (const r of results) {
        if (r.error) { say(`Could not read ${r.name}: ${r.error}`); continue; }
        const ev = { ...r, id: uid(), addedAt: now(), label: r.name, notes: '', collection: { by: '', method: '', from: '', when: '', custody: '' } };
        ev.findings = await api.findings(ev);
        if (ev.thumb) thumbs.current[ev.id] = ev.thumb;
        added.push(strip(ev));
      }
      k = { ...k, evidence: [...k.evidence, ...added] };
      for (const ev of added) k = await log(k, 'Evidence added', `${ev.name} (${ev.type}) SHA-256 ${ev.sha256}`);
      k.caseFindings = await api.caseFindings(k.evidence);
      const before = (k.links || []).length;
      k = await refreshConnections(k);
      if (k.links.length > before) k = await log(k, 'Connections detected', `${k.links.length - before} new connection(s) between exhibits`);
      setKase(k); setDirty(true);
      if (added.length) say(`Added ${added.length} item${added.length > 1 ? 's' : ''} of evidence`);
    } finally { setBusy(null); }
  }, [kase, log, say]);

  const save = useCallback(async () => {
    if (!kase) return;
    const data = { ...kase, savedAt: now() };
    let f = file;
    if (f) await api.saveCase(f, data, pass);
    else { f = await api.saveCaseAs(data, pass, `${(kase.meta.name || 'case').replace(/[^\w\- ]+/g, '').trim() || 'case'}.mrcase`); if (!f) return; setFile(f); }
    setKase(data); setDirty(false); say('Case saved and encrypted');
  }, [kase, file, pass, say]);

  const lock = useCallback(() => {
    setLockedFile(file); setKase(null); setPass(null); setSelected(null); thumbs.current = {}; setView('dashboard');
  }, [file]);

  // Ctrl+S to save
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  // Auto-lock after inactivity, only when there are no unsaved changes.
  useEffect(() => {
    if (!kase) return undefined;
    let t;
    const reset = () => { clearTimeout(t); t = setTimeout(() => { if (!dirty && file) lock(); }, IDLE_LOCK_MIN * 60000); };
    ['mousemove', 'keydown', 'mousedown'].forEach((e) => window.addEventListener(e, reset));
    reset();
    return () => { clearTimeout(t); ['mousemove', 'keydown', 'mousedown'].forEach((e) => window.removeEventListener(e, reset)); };
  }, [kase, dirty, file, lock]);

  const openEvidence = (id) => { setSelected(id); setView('inspect'); };

  if (!kase) {
    return <Start lockedFile={lockedFile} busy={busy} onOpened={async (k, f, p, demo) => {
      setKase(k); setFile(f); setPass(p); setDirty(!f); setLockedFile(null); setView('dashboard');
      if (demo) {
        const paths = await api.loadDemo();
        setBusy('Loading the demo evidence…');
        const results = await api.analyze(paths);
        let kk = k;
        for (const r of results) {
          const ev = { ...r, id: uid(), addedAt: now(), label: r.name, notes: '', collection: { by: 'Demo examiner', method: 'Copied from sample folder', from: 'Bundled demo files', when: now(), custody: 'Fictional sample data' } };
          ev.findings = await api.findings(ev);
          if (ev.thumb) thumbs.current[ev.id] = ev.thumb;
          kk = { ...kk, evidence: [...kk.evidence, strip(ev)] };
          kk = await log(kk, 'Evidence added', `${ev.name} (${ev.type}) SHA-256 ${ev.sha256}`);
        }
        kk.caseFindings = await api.caseFindings(kk.evidence);
        kk = await refreshConnections(kk);
        kk = await log(kk, 'Connections detected', `${kk.links.length} connection(s) between exhibits`);
        setKase(kk); setBusy(null);
      }
    }} log={log} />;
  }

  const ev = kase.evidence.find((e) => e.id === selected);
  const attention = kase.evidence.reduce((n, e) => n + (e.findings || []).filter((f) => f.attention).length, 0);
  const nav = [
    ['dashboard', 'Dashboard', null], ['evidence', 'Evidence', kase.evidence.length], ['claims', 'Claims', kase.claims.length],
    ['connections', 'Connections', (kase.links || []).filter((l) => l.status !== 'dismissed').length], ['timeline', 'Timeline', null], ['history', 'Case history', kase.history.length], ['report', 'Report', null],
  ];
  const props = { kase, update, addEvidence, openEvidence, setView, say, thumbs, log, setKase, setDirty };

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><Logo /><div><b>Metadata Reviewer</b><span>Offline · encrypted</span></div></div>
        <div className="casecard"><b>{kase.meta.name}</b><span>{kase.meta.number || 'No case number'}</span>
          <div className="small muted" style={{ marginTop: 4 }}>{file ? 'Saved to your computer' : 'Not saved yet'}{dirty ? ' · unsaved changes' : ''}</div></div>
        {nav.map(([k, l, c]) => (
          <button key={k} className={`nav ${view === k || (k === 'evidence' && view === 'inspect') ? 'on' : ''}`} onClick={() => setView(k)}>
            <span>{l}</span>{c != null && <span className="count">{c}</span>}
          </button>
        ))}
        <div className="grow" />
        {attention > 0 && <div className="small muted" style={{ padding: '0 10px 10px' }}>{attention} findings need attention</div>}
        <button className="btn primary" onClick={save}>{file ? 'Save case' : 'Save case as…'}</button>
        <button className="btn" style={{ marginTop: 6 }} onClick={lock} disabled={dirty} title={dirty ? 'Save first' : ''}>Lock and close</button>
      </aside>
      <main className="main">
        {busy && <div className="banner warn">{busy}</div>}
        {view === 'dashboard' && <Dashboard {...props} />}
        {view === 'evidence' && <EvidenceList {...props} />}
        {view === 'inspect' && ev && <Inspector {...props} ev={ev} />}
        {view === 'claims' && <Claims {...props} />}
        {view === 'connections' && <Connections {...props} />}
        {view === 'timeline' && <Timeline {...props} />}
        {view === 'history' && <History {...props} />}
        {view === 'report' && <ReportView {...props} />}
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Logo() {
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      <rect x="4" y="3" width="21" height="27" rx="3" fill="var(--blue)" />
      <rect x="8" y="9" width="13" height="2" rx="1" fill="#fff" opacity=".85" /><rect x="8" y="14" width="10" height="2" rx="1" fill="#fff" opacity=".6" />
      <circle cx="22" cy="22" r="6.5" fill="var(--panel)" stroke="var(--ink)" strokeWidth="2.2" /><path d="M26.5 26.5l4 4" stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function Start({ onOpened, lockedFile, busy, log }) {
  const [mode, setMode] = useState(lockedFile ? 'open' : null);
  const [f, setF] = useState({ name: '', number: '', court: '', examiner: '', p1: '', p2: '' });
  const [openFile, setOpenFile] = useState(lockedFile);
  const [openPass, setOpenPass] = useState('');
  const [err, setErr] = useState(null);
  const [working, setWorking] = useState(false);

  const create = async (demo) => {
    setErr(null);
    const meta = demo ? { name: 'Sample v. Doe (demo)', number: 'DEMO-2019-0514', court: 'Fictional sample case', examiner: 'Demo examiner' }
      : { name: f.name.trim(), number: f.number.trim(), court: f.court.trim(), examiner: f.examiner.trim() };
    if (!demo) {
      if (!meta.name) return setErr('Give the case a name.');
      if (f.p1.length < 8) return setErr('Use a passphrase of at least 8 characters.');
      if (f.p1 !== f.p2) return setErr('The passphrases do not match.');
    }
    let k = { format: 1, meta: { ...meta, createdAt: now() }, evidence: [], claims: [], history: [], caseFindings: [], links: [] };
    k = await log(k, 'Case created', meta.name);
    onOpened(k, null, demo ? 'demo-passphrase' : f.p1, demo);
  };
  const open = async () => {
    setErr(null); setWorking(true);
    try {
      const r = await window.mr.openCaseFile(openFile, openPass);
      if (!r.ok) return setErr(r.error);
      let k = r.data;
      if (!k.links) k.links = [];
      k = await log(k, 'Case opened', '');
      onOpened(k, r.file, openPass, false);
    } finally { setWorking(false); }
  };

  return (
    <div className="start"><div className="startbox">
      <div className="row" style={{ marginBottom: 18 }}><Logo /><span className="muted">Metadata Reviewer · prototype</span></div>
      <h1>See what the metadata can prove, and where it stops.</h1>
      <p className="lead">Add evidence, state the claim it is offered for, and walk it through five questions. Everything stays on this computer, inside one encrypted case file that only you hold.</p>
      <div className="fiveq">{['source', 'meaning', 'integrity', 'attribution', 'corroboration'].map((q) => <span key={q}><i className={`qdot q-${q}`} />{q[0].toUpperCase() + q.slice(1)}</span>)}</div>
      {busy && <div className="banner warn">{busy}</div>}
      {err && <div className="banner err">{err}</div>}
      {!mode && (
        <div className="grid g3">
          <button className="tile" onClick={() => setMode('new')}><h2>New case</h2><p className="muted small">Create an empty, encrypted case.</p></button>
          <button className="tile" onClick={() => setMode('open')}><h2>Open case</h2><p className="muted small">Open a .mrcase file with its passphrase.</p></button>
          <button className="tile" onClick={() => create(true)}><h2>Try the demo</h2><p className="muted small">A fictional case with a photo, an edited copy, a contract, an invoice, an email and two network logs.</p></button>
        </div>
      )}
      {mode === 'new' && (
        <div className="card" style={{ maxWidth: 620 }}>
          <h2 style={{ marginBottom: 14 }}>New case</h2>
          <div className="grid g2">
            <label className="f"><span>Case name</span><input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="State v. Smith" autoFocus /></label>
            <label className="f"><span>Case number</span><input type="text" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
            <label className="f"><span>Court or matter</span><input type="text" value={f.court} onChange={(e) => setF({ ...f, court: e.target.value })} /></label>
            <label className="f"><span>Examiner or reviewer</span><input type="text" value={f.examiner} onChange={(e) => setF({ ...f, examiner: e.target.value })} /></label>
            <label className="f"><span>Passphrase</span><input type="password" value={f.p1} onChange={(e) => setF({ ...f, p1: e.target.value })} /></label>
            <label className="f"><span>Repeat passphrase</span><input type="password" value={f.p2} onChange={(e) => setF({ ...f, p2: e.target.value })} /></label>
          </div>
          <div className="banner warn small">The passphrase is never stored anywhere. If it is lost, the case cannot be opened by anyone, including you.</div>
          <div className="row"><button className="btn primary" onClick={() => create(false)}>Create case</button><button className="btn" onClick={() => setMode(null)}>Back</button></div>
        </div>
      )}
      {mode === 'open' && (
        <div className="card" style={{ maxWidth: 620 }}>
          <h2 style={{ marginBottom: 14 }}>{lockedFile ? 'Case locked' : 'Open case'}</h2>
          <label className="f"><span>Case file</span>
            <div className="row"><input type="text" readOnly value={openFile || ''} placeholder="No file chosen" style={{ flex: 1 }} />
              <button className="btn" onClick={async () => { const p = await window.mr.pickCaseFile(); if (p) setOpenFile(p); }}>Choose…</button></div></label>
          <label className="f"><span>Passphrase</span><input type="password" value={openPass} onChange={(e) => setOpenPass(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && openFile && open()} /></label>
          <div className="row"><button className="btn primary" disabled={!openFile || !openPass || working} onClick={open}>{working ? 'Decrypting…' : 'Open'}</button><button className="btn" onClick={() => setMode(null)}>Back</button></div>
        </div>
      )}
      <p className="small muted" style={{ marginTop: 28 }}>Method: the five-question framework from “Beyond the Visible Record: A Practical Framework for Evaluating Metadata in Court.” This tool assists reasoning; it does not decide admissibility or weight.</p>
    </div></div>
  );
}

// Connection detector: finds places where two pieces of evidence agree or
// conflict, and says whether they are independent sources.
//
// Following the paper's corroboration question, the important part is not the
// match itself but whether the two records come from separate systems. A copy
// or an edited version of the same photo agrees with the original by
// definition, so it is labelled "same underlying source", not corroboration.
const { timelineEvents } = require('./findings.cjs');

const TIME_WINDOW_MIN = 15;
const GEO_RADIUS_M = 250;
const MAX_LINKS = 80;

const has = (v) => v !== undefined && v !== null && v !== '';
const label = (e) => e.label || e.name;
function pairKey(kind, a, b) { return [kind, ...[a, b].sort()].join('|'); }
function fmtUtc(ms) { return new Date(ms).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'); }
function minutes(ms) { const m = Math.abs(ms) / 60000; return m < 1 ? `${Math.round(Math.abs(ms) / 1000)} seconds` : `${m.toFixed(m < 10 ? 1 : 0)} minutes`; }

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000; const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Which system produced each kind of evidence, used to judge independence.
function systemOf(e) {
  const x = e.exif || {};
  if (e.type === 'photo') return `camera:${x.Make || ''} ${x.Model || ''}`.trim();
  if (e.type === 'email') return 'mail servers';
  if (e.type === 'network') return `log:${(e.specific && e.specific.hosts && e.specific.hosts[0]) || e.name}`;
  if (e.type === 'document' || e.type === 'pdf') return `app:${e.name}`;
  return `file:${e.name}`;
}

function isDerivedPhotoPair(a, b) {
  if (a.type !== 'photo' || b.type !== 'photo') return false;
  const xa = a.exif || {}, xb = b.exif || {};
  const t = (v) => String(v || '').slice(0, 19);
  return has(xa.DateTimeOriginal) && t(xa.DateTimeOriginal) === t(xb.DateTimeOriginal) && xa.Model === xb.Model;
}
// In a derived pair, the later or edited copy. Its agreements with other evidence
// would only repeat the original's, so time links are not drawn from it.
function derivativeIds(evidence) {
  const ids = new Set();
  const photos = evidence.filter((e) => e.type === 'photo');
  const edited = (e) => /photoshop|lightroom|gimp|snapseed|picsart|canva|affinity|pixelmator|facetune|instagram|whatsapp|paint/i.test((e.exif || {}).Software || '');
  for (let i = 0; i < photos.length; i++) for (let j = i + 1; j < photos.length; j++) {
    const a = photos[i], b = photos[j];
    if (!isDerivedPhotoPair(a, b)) continue;
    if (edited(a) !== edited(b)) ids.add(edited(a) ? a.id : b.id);
    else ids.add(String((a.exif || {}).ModifyDate || '') > String((b.exif || {}).ModifyDate || '') ? a.id : b.id);
  }
  return ids;
}

function independence(a, b) {
  if (a.sha256 === b.sha256) return { value: 'no', why: 'The two files are byte-for-byte identical, so they are one record, not two.' };
  if (isDerivedPhotoPair(a, b)) return { value: 'no', why: 'Both photos carry the same original capture time from the same camera model, so one is very likely an edited or exported copy of the other.' };
  if (systemOf(a) === systemOf(b)) return { value: 'unsure', why: 'Both records appear to come from the same system, so they may repeat one observation.' };
  return { value: 'likely', why: 'The records were produced by different systems. Confirm that neither was derived from the other before treating them as independent.' };
}

function L(kind, relation, a, b, title, observed, supports, limits, extra = {}) {
  const ind = extra.independence || independence(a, b);
  return { key: pairKey(kind, a.id, b.id), kind, relation, a: a.id, b: b.id, title, observed, supports, limits,
    independence: ind.value, independenceWhy: ind.why, auto: true, ...extra.fields };
}

// ---------------------------------------------------------------- time
function timedEvents(evidence) {
  // Only events with a known time basis; file system times of copies are excluded.
  return timelineEvents(evidence)
    .filter((t) => t.basis !== 'file system' && !/no offset/.test(String(t.when)))
    .map((t) => ({ ...t, ms: Date.parse(t.when) }))
    .filter((t) => !isNaN(t.ms));
}
function logEntryTimes(e) {
  if (e.type !== 'network' || !e.specific) return [];
  return e.specific.rows.filter((r) => r.time && r.time.iso).map((r) => ({ ms: Date.parse(r.time.iso), n: r.n, raw: r.raw, ips: r.ips }));
}

function timeLinks(evidence) {
  const out = [];
  const byId = Object.fromEntries(evidence.map((e) => [e.id, e]));
  const events = timedEvents(evidence);
  const skip = derivativeIds(evidence);
  const logs = Object.fromEntries(evidence.filter((e) => e.type === 'network').map((e) => [e.id, logEntryTimes(e)]));
  for (let i = 0; i < evidence.length; i++) {
    for (let j = i + 1; j < evidence.length; j++) {
      const a = evidence[i], b = evidence[j];
      if (isDerivedPhotoPair(a, b) || a.sha256 === b.sha256 || skip.has(a.id) || skip.has(b.id)) continue; // copies handled separately
      let best = null;
      const ea = events.filter((t) => t.evidenceId === a.id && !(a.type === 'network'));
      const eb = events.filter((t) => t.evidenceId === b.id && !(b.type === 'network'));
      for (const x of ea) for (const y of eb) {
        const d = y.ms - x.ms;
        if (Math.abs(d) <= TIME_WINDOW_MIN * 60000 && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, x: { label: x.label, ms: x.ms, basis: x.basis }, y: { label: y.label, ms: y.ms, basis: y.basis } };
      }
      // event vs individual log entries
      const pairs = [[a, b, ea, logs[b.id]], [b, a, eb, logs[a.id]]];
      for (const [ev, lg, evs, entries] of pairs) {
        if (!entries || !entries.length) continue;
        for (const x of evs) for (const r of entries) {
          const d = r.ms - x.ms;
          if (Math.abs(d) <= TIME_WINDOW_MIN * 60000 && (!best || Math.abs(d) < Math.abs(best.d))) {
            const xi = { label: x.label, ms: x.ms, basis: x.basis }; const yi = { label: `Log entry #${r.n}`, ms: r.ms, basis: 'logging system clock' };
            best = ev === a ? { d, x: xi, y: yi } : { d: -d, x: yi, y: xi };
          }
        }
      }
      if (!best) continue;
      const sameClock = best.x.basis === best.y.basis;
      out.push(L('time', 'agrees', a, b, `Close in time (${minutes(best.d)} apart)`,
        `${label(a)}: ${best.x.label} at ${fmtUtc(best.x.ms)} (${best.x.basis}). ${label(b)}: ${best.y.label} at ${fmtUtc(best.y.ms)} (${best.y.basis}).`,
        'The two records place events within the same short window, which is consistent with one sequence of activity.',
        `${sameClock ? 'Both times come from the same kind of clock. ' : 'The times come from different clocks, so allow for drift or wrong settings on either. '}Being close in time does not show the events are related, or that the same person was involved.`));
    }
  }
  return out;
}

// ---------------------------------------------------------------- place
function placeLinks(evidence) {
  const out = [];
  const geo = evidence.filter((e) => e.exif && has(e.exif.GPSLatitude) && has(e.exif.GPSLongitude));
  for (let i = 0; i < geo.length; i++) for (let j = i + 1; j < geo.length; j++) {
    const a = geo[i], b = geo[j];
    const d = haversine(Number(a.exif.GPSLatitude), Number(a.exif.GPSLongitude), Number(b.exif.GPSLatitude), Number(b.exif.GPSLongitude));
    if (d > GEO_RADIUS_M) continue;
    out.push(L('place', 'agrees', a, b, `Same place (${Math.round(d)} m apart)`,
      `${label(a)} at ${a.exif.GPSLatitude}, ${a.exif.GPSLongitude}; ${label(b)} at ${b.exif.GPSLatitude}, ${b.exif.GPSLongitude}.`,
      'Both files record a location within a short distance of each other.',
      'Location estimates can be off by tens of metres or more, and GPS fields can be edited. Same place does not mean the same time or the same person.'));
  }
  return out;
}

// ---------------------------------------------------------------- device
function deviceLinks(evidence) {
  const out = [];
  const photos = evidence.filter((e) => e.type === 'photo' && e.exif && has(e.exif.Model));
  for (let i = 0; i < photos.length; i++) for (let j = i + 1; j < photos.length; j++) {
    const a = photos[i], b = photos[j]; const xa = a.exif, xb = b.exif;
    const serialA = xa.SerialNumber || xa.BodySerialNumber, serialB = xb.SerialNumber || xb.BodySerialNumber;
    if (isDerivedPhotoPair(a, b)) {
      const later = derivativeIds([a, b]).has(a.id) ? a : b;
      const sw = [xa.Software, xb.Software].filter(Boolean).join(' / ');
      out.push(L('derived', 'derived', a, b, `${label(later)} is probably an edited copy`,
        `Same original capture time (${xa.DateTimeOriginal}) and camera model (${xa.Model}). Software: ${sw || 'not recorded'}.${xa.ModifyDate !== xb.ModifyDate ? ` Saved again at different times (${xa.ModifyDate || '—'} vs ${xb.ModifyDate || '—'}).` : ''}`,
        'The two files likely share one origin. Comparing them can show what was changed in the later version.',
        'They are not two confirmations of the same event. Agreement between them is expected and adds no independent support.'));
      continue;
    }
    if (serialA && serialB && serialA === serialB) {
      out.push(L('device', 'agrees', a, b, 'Same camera serial number', `Both record serial ${serialA} (${xa.Make || ''} ${xa.Model}).`,
        'Both photos were most likely taken with the same physical device.', 'Serial numbers can be edited, and the same device can be used by different people.'));
    } else if (xa.Make === xb.Make && xa.Model === xb.Model) {
      out.push(L('device', 'agrees', a, b, 'Same camera model', `Both record ${xa.Make || ''} ${xa.Model}.`,
        'Consistent with one device, if other evidence links them.', 'Many people own the same model. This is weak on its own.'));
    }
  }
  return out;
}

// ---------------------------------------------------------------- IP addresses
function ipsOf(e) {
  const map = {};
  const add = (ip, where) => { if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || ip.startsWith('127.')) return; (map[ip] = map[ip] || []).push(where); };
  if (e.type === 'email' && e.specific) e.specific.received.forEach((h) => (h.text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []).forEach((ip) => add(ip, `Received header ${h.hop} from the top`)));
  if (e.type === 'network' && e.specific) e.specific.ips.forEach((i) => add(i.ip, `${i.count} log entr${i.count === 1 ? 'y' : 'ies'}`));
  return map;
}
function ipLinks(evidence) {
  const out = [];
  const withIps = evidence.map((e) => ({ e, ips: ipsOf(e) })).filter((x) => Object.keys(x.ips).length);
  for (let i = 0; i < withIps.length; i++) for (let j = i + 1; j < withIps.length; j++) {
    const A = withIps[i], B = withIps[j];
    const shared = Object.keys(A.ips).filter((ip) => B.ips[ip]);
    if (!shared.length) continue;
    const priv = shared.filter((ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip));
    out.push(L('ip', 'agrees', A.e, B.e, `Same IP address${shared.length > 1 ? 'es' : ''} (${shared.slice(0, 3).join(', ')}${shared.length > 3 ? '…' : ''})`,
      shared.slice(0, 5).map((ip) => `${ip}: ${A.ips[ip].join(', ')} in ${label(A.e)}; ${B.ips[ip].join(', ')} in ${label(B.e)}`).join('. ') + '.',
      'Both records involve the same network address, which can tie activity in one to activity in the other.',
      `${priv.length ? 'Private addresses such as ' + priv[0] + ' are reused on countless home and office networks, so they only connect records from the same network. ' : ''}An IP address identifies a connection, not a person, and can be shared or reassigned over time.`));
  }
  return out;
}

// ---------------------------------------------------------------- names and organisations
const STOP = new Set(['the', 'and', 'inc', 'llc', 'ltd', 'co', 'of', 'office', 'pc', 'user', 'admin', 'owner', 'microsoft', 'billing', 'sales']);
function namesOf(e) {
  const out = [];
  const add = (v, field) => { if (has(v)) out.push({ v: String(v), field }); };
  const x = e.exif || {};
  add(x.Artist, 'Artist'); add(x.OwnerName, 'Owner name'); add(x.Copyright, 'Copyright');
  if (e.type === 'document' && e.specific) { const p = e.specific.props; add(p.creator, 'Author'); add(p.lastModifiedBy, 'Last modified by'); add(p.company, 'Company'); add(p.manager, 'Manager'); }
  if (e.type === 'pdf' && e.specific) (e.specific.info.Author || []).forEach((v) => add(v, 'Author'));
  if (e.type === 'email' && e.specific) {
    const m = (e.specific.from || '').match(/^"?([^"<]+?)"?\s*<([^>]+)>/);
    if (m) { add(m[1], 'From name'); add(m[2].split('@')[1].split('.')[0], 'Sender domain'); } else add(e.specific.from, 'From');
    add(e.specific.to, 'To');
  }
  return out;
}
const tokens = (s) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));
function nameLinks(evidence) {
  const out = [];
  const list = evidence.map((e) => ({ e, names: namesOf(e) })).filter((x) => x.names.length);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const A = list[i], B = list[j]; const hits = [];
    for (const na of A.names) for (const nb of B.names) {
      const ta = tokens(na.v), tb = tokens(nb.v);
      const joinA = ta.join(''), joinB = tb.join('');
      const shared = ta.filter((t) => tb.includes(t));
      const domainHit = (na.field === 'Sender domain' && joinB.includes(na.v.toLowerCase().replace(/[^a-z0-9]/g, ''))) || (nb.field === 'Sender domain' && joinA.includes(nb.v.toLowerCase().replace(/[^a-z0-9]/g, '')));
      if (shared.length >= 2 || (shared.length === 1 && ta.length === 1 && tb.length === 1) || domainHit) hits.push(`${na.field} “${na.v}” (${label(A.e)}) and ${nb.field} “${nb.v}” (${label(B.e)})`);
    }
    if (!hits.length) continue;
    out.push(L('name', 'agrees', A.e, B.e, 'Same name or organisation', [...new Set(hits)].slice(0, 3).join('; ') + '.',
      'The two records mention the same person or organisation, which may connect them to the same parties.',
      'Author and sender names are settings typed into software, not verified identity. Matching names can also be coincidence.'));
  }
  return out;
}

// ---------------------------------------------------------------- identical content
function contentLinks(evidence) {
  const out = [];
  for (let i = 0; i < evidence.length; i++) for (let j = i + 1; j < evidence.length; j++) {
    const a = evidence[i], b = evidence[j];
    if (a.sha256 === b.sha256) out.push(L('identical', 'derived', a, b, 'Identical files', `Both have SHA-256 ${a.sha256}.`, 'The files have exactly the same contents.', 'Two copies are one record. They do not confirm each other.'));
    for (const [m, o] of [[a, b], [b, a]]) {
      if (m.type !== 'email' || !m.specific) continue;
      const att = m.specific.attachments.find((x) => x.sha256 === o.sha256);
      if (att) out.push(L('attachment', 'derived', m, o, 'File was attached to the email', `${label(o)} matches attachment “${att.filename}” in ${label(m)} (same SHA-256).`,
        'This exact file was sent in that email, so its contents existed by the time the email was sent.', 'The attachment and the file are the same record; this places the file in time but does not independently confirm its contents.',
        { independence: { value: 'no', why: 'The file is the email attachment itself.' } }));
    }
  }
  return out;
}

// ---------------------------------------------------------------- conflicts
function conflictLinks(evidence) {
  const out = [];
  // Photos claiming the same device and place but far apart in time, or same time but far apart in place.
  const geo = evidence.filter((e) => e.type === 'photo' && e.exif && has(e.exif.GPSLatitude) && has(e.exif.GPSDateTime));
  for (let i = 0; i < geo.length; i++) for (let j = i + 1; j < geo.length; j++) {
    const a = geo[i], b = geo[j];
    const ta = Date.parse(String(a.exif.GPSDateTime).replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T').replace(/Z?$/, 'Z'));
    const tb = Date.parse(String(b.exif.GPSDateTime).replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T').replace(/Z?$/, 'Z'));
    const d = haversine(Number(a.exif.GPSLatitude), Number(a.exif.GPSLongitude), Number(b.exif.GPSLatitude), Number(b.exif.GPSLongitude));
    const hours = Math.abs(ta - tb) / 3600000;
    if (!isNaN(ta) && !isNaN(tb) && a.exif.Model === b.exif.Model && hours > 0 && d / 1000 / hours > 900) {
      out.push(L('conflict', 'conflicts', a, b, 'Impossible travel for one device',
        `${Math.round(d / 1000)} km apart but only ${minutes(ta - tb)} between GPS fixes, on the same camera model.`,
        'If these are the same device, at least one location or time is wrong.', 'They may simply be two different devices of the same model.'));
    }
  }
  return out;
}

function detectConnections(evidence) {
  const all = [...contentLinks(evidence), ...deviceLinks(evidence), ...placeLinks(evidence), ...timeLinks(evidence), ...ipLinks(evidence), ...nameLinks(evidence), ...conflictLinks(evidence)];
  const seen = new Set(); const out = [];
  for (const l of all) { if (seen.has(l.key)) continue; seen.add(l.key); out.push(l); }
  return out.slice(0, MAX_LINKS);
}

module.exports = { detectConnections };

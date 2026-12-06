// Metadata extraction. Runs in the Electron main process (Node), never in the UI.
// Every extractor only READS the evidence file; nothing is written next to it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const JSZip = require('jszip');
const { simpleParser } = require('mailparser');

let exiftool = null;
function getExiftool() {
  if (!exiftool) {
    const { ExifTool } = require('exiftool-vendored');
    exiftool = new ExifTool({ taskTimeoutMillis: 30000 });
  }
  return exiftool;
}
async function closeExiftool() { if (exiftool) await exiftool.end(); }

const EXT_TYPES = {
  photo: ['jpg', 'jpeg', 'heic', 'heif', 'png', 'tif', 'tiff', 'webp', 'gif', 'dng', 'cr2', 'nef', 'arw'],
  document: ['docx', 'xlsx', 'pptx', 'docm', 'xlsm', 'pptm'],
  pdf: ['pdf'],
  email: ['eml'],
  network: ['log', 'csv', 'json', 'jsonl', 'ndjson', 'syslog', 'txt'],
  media: ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'mp3', 'm4a', 'wav', 'aac'],
};
function detectType(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  for (const [t, list] of Object.entries(EXT_TYPES)) if (list.includes(ext)) return t;
  return 'other';
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

function fsTimes(st) {
  const iso = (d) => (d && !isNaN(d) ? d.toISOString() : null);
  return { created: iso(st.birthtime), modified: iso(st.mtime), accessed: iso(st.atime), changed: iso(st.ctime), size: st.size };
}

// Turn exiftool's tag objects into plain JSON values.
function plainTags(tags) {
  const out = {};
  for (const [k, v] of Object.entries(tags || {})) {
    if (['SourceFile', 'errors', 'warnings', 'ThumbnailImage', 'PreviewImage'].includes(k)) continue;
    if (v == null) continue;
    if (typeof v === 'object') {
      if (typeof v.toISOString === 'function' && v.rawValue !== undefined) out[k] = String(v.rawValue);
      else if (v.rawValue !== undefined) out[k] = String(v.rawValue);
      else if (typeof v.toString === 'function' && v.constructor && v.constructor.name.startsWith('Exif')) out[k] = v.toString();
      else { try { out[k] = JSON.stringify(v); } catch { out[k] = String(v); } }
    } else out[k] = v;
  }
  return out;
}

async function readExif(file) {
  try {
    const tags = await getExiftool().read(file, { ignoreZeroZeroLatLon: false });
    return { tags: plainTags(tags), error: null };
  } catch (e) {
    return { tags: {}, error: String(e.message || e) };
  }
}

async function readThumb(file, type) {
  if (type !== 'photo') return null;
  const ext = path.extname(file).toLowerCase();
  const st = fs.statSync(file);
  if (['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext) && st.size < 25 * 1024 * 1024) {
    const mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  }
  return null;
}

// ---------- Office Open XML (docx/xlsx/pptx) ----------
function xmlVal(xml, tag) {
  const m = xml.match(new RegExp(`<(?:[\\w]+:)?${tag}[^>]*>([\\s\\S]*?)</(?:[\\w]+:)?${tag}>`));
  return m ? m[1].replace(/<[^>]+>/g, '').trim() : null;
}
async function readOffice(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const core = zip.file('docProps/core.xml') ? await zip.file('docProps/core.xml').async('string') : '';
  const app = zip.file('docProps/app.xml') ? await zip.file('docProps/app.xml').async('string') : '';
  const custom = zip.file('docProps/custom.xml') ? await zip.file('docProps/custom.xml').async('string') : '';
  const props = {
    title: xmlVal(core, 'title'), subject: xmlVal(core, 'subject'), creator: xmlVal(core, 'creator'),
    lastModifiedBy: xmlVal(core, 'lastModifiedBy'), revision: xmlVal(core, 'revision'),
    created: xmlVal(core, 'created'), modified: xmlVal(core, 'modified'), lastPrinted: xmlVal(core, 'lastPrinted'),
    application: xmlVal(app, 'Application'), appVersion: xmlVal(app, 'AppVersion'), template: xmlVal(app, 'Template'),
    totalTime: xmlVal(app, 'TotalTime'), pages: xmlVal(app, 'Pages'), words: xmlVal(app, 'Words'),
    company: xmlVal(app, 'Company'), manager: xmlVal(app, 'Manager'),
  };
  const customProps = [...custom.matchAll(/name="([^"]+)"[^>]*>\s*<vt:\w+>([^<]*)</g)].map((m) => ({ name: m[1], value: m[2] }));
  const parts = Object.keys(zip.files);
  let trackedChanges = 0, comments = 0, rsids = 0;
  if (zip.file('word/document.xml')) {
    const doc = await zip.file('word/document.xml').async('string');
    trackedChanges = (doc.match(/<w:(ins|del) /g) || []).length;
    rsids = new Set(doc.match(/w:rsidR="[0-9A-F]+"/g) || []).size;
  }
  if (zip.file('word/comments.xml')) comments = ((await zip.file('word/comments.xml').async('string')).match(/<w:comment /g) || []).length;
  const zipDates = Object.values(zip.files).map((f) => f.date && f.date.toISOString()).filter(Boolean);
  return { props, customProps, partCount: parts.length, trackedChanges, comments, rsidCount: rsids,
    hasMacros: parts.some((p) => /vbaProject\.bin$/i.test(p)), zipEntryDates: [...new Set(zipDates)].slice(0, 5) };
}

// ---------- PDF ----------
function pdfDate(s) {
  if (!s) return null;
  const m = s.match(/D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Z+\-])?(\d{2})?'?(\d{2})?/);
  if (!m) return s;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', se = '00', z, oh, om] = m;
  const off = !z ? '' : z === 'Z' ? 'Z' : `${z}${oh || '00'}:${om || '00'}`;
  return `${y}-${mo}-${d}T${h}:${mi}:${se}${off}`;
}
function readPdf(file) {
  const buf = fs.readFileSync(file);
  const txt = buf.toString('latin1');
  const header = (txt.match(/^%PDF-(\d\.\d)/) || [])[1] || null;
  const eofCount = (txt.match(/%%EOF/g) || []).length;
  const field = (name) => {
    const re = new RegExp(`/${name}\\s*\\(((?:\\\\.|[^\\\\)])*)\\)`, 'g');
    const vals = [...txt.matchAll(re)].map((m) => m[1].replace(/\\(.)/g, '$1'));
    const hex = [...txt.matchAll(new RegExp(`/${name}\\s*<([0-9A-Fa-f]+)>`, 'g'))].map((m) => {
      const b = Buffer.from(m[1], 'hex');
      return b[0] === 0xfe && b[1] === 0xff ? b.slice(2).swap16().toString('utf16le') : b.toString('latin1');
    });
    return [...vals, ...hex];
  };
  const info = {};
  for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate']) {
    const v = field(k);
    if (v.length) info[k] = k.endsWith('Date') ? v.map(pdfDate) : v;
  }
  const xmp = {};
  const xm = txt.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/);
  if (xm) {
    for (const k of ['xmp:CreateDate', 'xmp:ModifyDate', 'xmp:MetadataDate', 'xmp:CreatorTool', 'pdf:Producer', 'xmpMM:DocumentID', 'xmpMM:InstanceID']) {
      const m = xm[0].match(new RegExp(`<${k}>([^<]*)</${k}>|${k}="([^"]*)"`));
      if (m) xmp[k] = (m[1] || m[2]).trim();
    }
    const hist = [...xm[0].matchAll(/stEvt:action="?([^"<\s]+)"?[\s\S]*?stEvt:when="?([^"<\s]+)"?/g)].map((m) => ({ action: m[1], when: m[2] }));
    if (hist.length) xmp.history = hist.slice(0, 20);
  }
  return { version: header, incrementalSaves: Math.max(0, eofCount - 1), eofCount, info, xmp,
    hasJavaScript: /\/JavaScript|\/JS\s/.test(txt), hasSignature: /\/ByteRange\s*\[/.test(txt), encrypted: /\/Encrypt\s/.test(txt) };
}

// ---------- Email (.eml) ----------
async function readEmail(file) {
  const mail = await simpleParser(fs.readFileSync(file), { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true });
  const headerList = (mail.headerLines || []).map((h) => ({ key: h.key, line: h.line }));
  const received = headerList.filter((h) => h.key === 'received').map((h, i) => {
    const line = h.line.replace(/^Received:\s*/i, '').replace(/\s+/g, ' ');
    const parts = line.split(';');
    const dateStr = parts.length > 1 ? parts[parts.length - 1].trim() : null;
    const d = dateStr ? new Date(dateStr) : null;
    return { hop: i + 1, text: parts[0].trim(), date: d && !isNaN(d) ? d.toISOString() : null, rawDate: dateStr };
  });
  const auth = headerList.filter((h) => ['authentication-results', 'received-spf', 'arc-authentication-results'].includes(h.key)).map((h) => h.line);
  const addr = (a) => (a ? a.text : null);
  return {
    from: addr(mail.from), to: addr(mail.to), cc: addr(mail.cc), replyTo: addr(mail.replyTo),
    subject: mail.subject || null, date: mail.date ? mail.date.toISOString() : null,
    rawDate: (headerList.find((h) => h.key === 'date') || {}).line || null,
    messageId: mail.messageId || null, inReplyTo: mail.inReplyTo || null, references: mail.references || null,
    returnPath: ((headerList.find((h) => h.key === 'return-path') || {}).line || '').replace(/^Return-Path:\s*/i, '') || null,
    xMailer: ((headerList.find((h) => h.key === 'x-mailer' || h.key === 'user-agent') || {}).line || '').replace(/^[^:]+:\s*/, '') || null,
    received, auth, dkim: headerList.some((h) => h.key === 'dkim-signature'),
    attachments: (mail.attachments || []).map((a) => ({ filename: a.filename, contentType: a.contentType, size: a.size,
      sha256: crypto.createHash('sha256').update(a.content).digest('hex') })),
    headerCount: headerList.length,
  };
}

// ---------- Network logs ----------
const IP_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const TIME_RES = [
  { re: /\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:?\d{2})?/, kind: 'iso' },
  { re: /\b([A-Z][a-z]{2} {1,2}\d{1,2} \d{2}:\d{2}:\d{2})\b/, kind: 'syslog' }, // RFC3164: no year, no zone
  { re: /\b(\d{1,2}\/[A-Z][a-z]{2}\/\d{4}:\d{2}:\d{2}:\d{2}) ([+-]\d{4})/, kind: 'clf' }, // Apache/NGINX
  { re: /\b(1[4-9]\d{8})(?:\.\d+)?\b/, kind: 'epoch' },
];
function parseLogTime(s) {
  for (const { re, kind } of TIME_RES) {
    const m = s.match(re);
    if (!m) continue;
    if (kind === 'iso') return { raw: m[0], iso: m[2] ? new Date(m[1].replace(' ', 'T') + (m[2].includes(':') || m[2] === 'Z' ? m[2] : m[2].slice(0, 3) + ':' + m[2].slice(3))).toISOString() : null, kind, hasZone: !!m[2] };
    if (kind === 'syslog') return { raw: m[0], iso: null, kind, hasZone: false };
    if (kind === 'clf') {
      const [d, mon, rest] = m[1].split('/');
      const [y, ...hms] = rest.split(':');
      const dt = new Date(`${d} ${mon} ${y} ${hms.join(':')} ${m[2]}`);
      return { raw: m[0], iso: isNaN(dt) ? null : dt.toISOString(), kind, hasZone: true };
    }
    if (kind === 'epoch') return { raw: m[0], iso: new Date(Number(m[1]) * 1000).toISOString(), kind, hasZone: true };
  }
  return null;
}
function splitCsv(line) {
  const out = []; let cur = ''; let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}
function readNetworkLog(file) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const ext = path.extname(file).toLowerCase();
  let format = 'text', header = null;
  const entries = [];
  const MAX = 5000;
  if (ext === '.json' && text.trim().startsWith('[')) {
    format = 'json';
    let arr = [];
    try { arr = JSON.parse(text); } catch { arr = []; }
    for (const o of arr.slice(0, MAX)) entries.push({ raw: JSON.stringify(o), fields: o });
  } else if (['.jsonl', '.ndjson'].includes(ext) || (lines[0] || '').trim().startsWith('{')) {
    format = 'jsonl';
    for (const l of lines.slice(0, MAX)) { try { entries.push({ raw: l, fields: JSON.parse(l) }); } catch { entries.push({ raw: l, fields: null }); } }
  } else if (ext === '.csv') {
    format = 'csv';
    header = splitCsv(lines[0] || '');
    for (const l of lines.slice(1, MAX + 1)) {
      const vals = splitCsv(l); const o = {};
      header.forEach((h, i) => (o[h] = vals[i]));
      entries.push({ raw: l, fields: o });
    }
  } else {
    for (const l of lines.slice(0, MAX)) entries.push({ raw: l, fields: null });
  }
  const timeKinds = {}; const ips = {}; let withTime = 0, withZone = 0;
  const rows = entries.map((e, i) => {
    const t = parseLogTime(e.raw);
    if (t) { withTime++; timeKinds[t.kind] = (timeKinds[t.kind] || 0) + 1; if (t.hasZone) withZone++; }
    const found = e.raw.match(IP_RE) || [];
    found.forEach((ip) => (ips[ip] = (ips[ip] || 0) + 1));
    const hostM = e.raw.match(/^[A-Z][a-z]{2} {1,2}\d{1,2} \d{2}:\d{2}:\d{2} (\S+)/);
    return { n: i + 1, time: t, ips: [...new Set(found)], host: hostM ? hostM[1] : null, raw: e.raw.slice(0, 600), fields: e.fields };
  });
  const times = rows.map((r) => r.time && r.time.iso).filter(Boolean).sort();
  const hosts = [...new Set(rows.map((r) => r.host).filter(Boolean))];
  // Exact duplicate lines (ignoring a leading syslog collector prefix) suggest a forwarded copy.
  const norm = (s) => s.replace(/^<\d+>/, '').replace(/^[A-Z][a-z]{2} {1,2}\d{1,2} \d{2}:\d{2}:\d{2} \S+ /, '');
  const seen = {}; let dupes = 0;
  rows.forEach((r) => { const k = norm(r.raw); if (seen[k]) dupes++; else seen[k] = 1; });
  return { format, header, totalLines: lines.length, truncated: entries.length >= MAX, rows: rows.slice(0, 2000),
    withTime, withZone, timeKinds, first: times[0] || null, last: times[times.length - 1] || null,
    ips: Object.entries(ips).sort((a, b) => b[1] - a[1]).slice(0, 50).map(([ip, count]) => ({ ip, count, private: /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(ip) })),
    hosts, duplicateLines: dupes };
}

async function analyzeFile(file) {
  const st = fs.statSync(file);
  const type = detectType(file);
  const [sha256, exif] = await Promise.all([sha256File(file), readExif(file)]);
  const result = { path: file, name: path.basename(file), type, sha256, fs: fsTimes(st), volume: path.parse(file).root,
    exif: exif.tags, exifError: exif.error, specific: null, specificError: null, thumb: null };
  try {
    if (type === 'document') result.specific = await readOffice(file);
    else if (type === 'pdf') result.specific = readPdf(file);
    else if (type === 'email') result.specific = await readEmail(file);
    else if (type === 'network') result.specific = readNetworkLog(file);
  } catch (e) { result.specificError = String(e.message || e); }
  try { result.thumb = await readThumb(file, type); } catch { result.thumb = null; }
  return result;
}

module.exports = { analyzeFile, sha256File, closeExiftool, detectType, parseLogTime };

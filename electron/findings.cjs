// Findings engine: turns extracted metadata into observations organised by the
// five questions from "Beyond the Visible Record": source, meaning, integrity,
// attribution, corroboration. Each finding states what was observed, what it
// supports, and what it does NOT support. No scores, no verdicts.

function F(q, title, observed, supports, limits, opts = {}) {
  return { q, title, observed, supports, limits, attention: !!opts.attention, fields: opts.fields || [] };
}
const has = (v) => v !== undefined && v !== null && v !== '';
function exifTime(s) {
  // "2019:05:14 17:31:02" (+ optional offset) -> Date (treated as given; caller decides basis)
  if (!has(s)) return null;
  const m = String(s).match(/(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?/);
  if (!m) return null;
  const local = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  // ms: the wall-clock reading (offset ignored) so fields from one device compare like for like.
  // utcMs: only when an offset is known.
  return { local: local.replace('T', ' '), offset: m[7] || null, ms: Date.parse(local + 'Z'),
    utcMs: m[7] ? Date.parse(local + m[7]) : null };
}
const fmt = (iso) => (iso ? iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC').replace(/Z$/, ' UTC') : 'not recorded');

function fsFindings(ev) {
  const out = []; const t = ev.fs;
  out.push(F('source', 'File system times come from this computer\'s file system',
    `Created ${fmt(t.created)}, modified ${fmt(t.modified)}, accessed ${fmt(t.accessed)} (read from volume ${ev.volume}).`,
    'These describe operations on this copy of the file, on this volume.',
    'They are written by the operating system, not by the camera, app or sender, and can be changed by software (for example SetFileTime) or by copying.',
    { fields: ['fs.created', 'fs.modified', 'fs.accessed'] }));
  if (t.created && t.modified && Date.parse(t.created) > Date.parse(t.modified) + 2000) {
    out.push(F('meaning', '"Created" is later than "modified": this is probably a copy',
      `Created ${fmt(t.created)} is after modified ${fmt(t.modified)}.`,
      'Copying usually gives the copy a new created time while keeping the modified time, so the created time likely records when this copy was made.',
      'It does not show when the original was written, or who copied it.', { attention: true, fields: ['fs.created', 'fs.modified'] }));
  }
  out.push(F('meaning', 'Access time is not a reliable record of opening',
    `Accessed ${fmt(t.accessed)}.`, 'At most, a rough indication that the file was read around then.',
    'NTFS can delay access-time updates by up to an hour or disable them entirely; FAT records only the date. Antivirus, indexing and backup software also touch files.',
    { fields: ['fs.accessed'] }));
  out.push(F('integrity', 'SHA-256 fingerprint recorded at intake',
    `SHA-256 ${ev.sha256} taken ${fmt(ev.addedAt)}.`,
    'Any later copy can be checked against this value; a match shows the bytes are unchanged since intake.',
    'A hash shows continuity after intake, not accuracy before it: a faithful copy can preserve an inaccurate value.',
    { fields: ['sha256'] }));
  return out;
}

function photoFindings(ev) {
  const x = ev.exif || {}; const out = [];
  const dto = exifTime(x.DateTimeOriginal); const dig = exifTime(x.CreateDate); const mod = exifTime(x.ModifyDate);
  const offset = x.OffsetTimeOriginal || x.OffsetTime || (dto && dto.offset);
  if (has(x.Make) || has(x.Model)) {
    out.push(F('source', 'Camera make and model recorded',
      `Make: ${x.Make || '—'}, Model: ${x.Model || '—'}${has(x.SerialNumber) || has(x.BodySerialNumber) ? `, serial ${x.SerialNumber || x.BodySerialNumber}` : ''}.`,
      'The image was most likely produced by (or labelled as) this model of device.',
      'Make and model identify a model, not a unique device, and they can be edited. A serial number, if present, is stronger but still not a person.',
      { fields: ['Make', 'Model', 'SerialNumber'] }));
  } else {
    out.push(F('source', 'No camera make or model',
      'The Make and Model fields are empty or missing.',
      'Consistent with a screenshot, an edited or exported image, or an image passed through a messaging or social media app.',
      'Missing fields do not by themselves mean the image was altered or forged.', { attention: true, fields: ['Make', 'Model'] }));
  }
  if (has(x.Software)) {
    const editor = /photoshop|lightroom|gimp|snapseed|picsart|canva|affinity|pixelmator|facetune|instagram|whatsapp|paint/i.test(x.Software);
    out.push(F('source', editor ? 'Editing or export software recorded' : 'Software / firmware field present',
      `Software: ${x.Software}.`,
      editor ? 'The file was probably saved by this application, so it may not be the camera original.' : 'Usually the camera or phone firmware that wrote the file.',
      'The field shows the last program that wrote it; it does not say what, if anything, was changed.', { attention: editor, fields: ['Software'] }));
  }
  if (dto) {
    out.push(F('meaning', 'Original capture time (DateTimeOriginal)',
      `DateTimeOriginal ${dto.local}${offset ? ` with offset ${offset}` : ' with no time-zone offset recorded'}.`,
      offset ? `Capture at ${dto.local} local time (${offset}).` : `Capture at ${dto.local} on the camera's own clock.`,
      offset ? 'Depends on the device clock being set correctly.' : 'Without an offset the time zone is unknown; do not treat it as UTC or as matching another system\'s local time. It also depends on the device clock being set correctly.',
      { attention: !offset, fields: ['DateTimeOriginal', 'OffsetTimeOriginal'] }));
  } else {
    out.push(F('meaning', 'No original capture time', 'DateTimeOriginal is missing.',
      'The file alone does not record when the picture was taken.',
      'Common after export, screenshots or sharing through apps; other records may still date the image.', { attention: true, fields: ['DateTimeOriginal'] }));
  }
  if (dto && dig && Math.abs(dto.ms - dig.ms) > 2000) {
    out.push(F('meaning', 'Capture and digitized times differ',
      `DateTimeOriginal ${dto.local} vs CreateDate (digitized) ${dig.local}.`,
      'The image may have been scanned or converted after capture.',
      'A difference alone does not show manipulation; find which event each field records on this device.', { attention: true, fields: ['DateTimeOriginal', 'CreateDate'] }));
  }
  if (dto && mod && mod.ms - dto.ms > 60000) {
    out.push(F('integrity', 'Image was saved again after capture',
      `ModifyDate ${mod.local} is later than capture ${dto.local}.`,
      'Some program rewrote the file after it was taken (editing, rotating, exporting or re-saving).',
      'It does not identify what changed. Compare with the native original if one can be obtained.', { attention: true, fields: ['ModifyDate'] }));
  }
  const lat = x.GPSLatitude, lon = x.GPSLongitude;
  if (has(lat) && has(lon)) {
    const gpsT = x.GPSDateTime || (has(x.GPSDateStamp) ? `${x.GPSDateStamp} ${x.GPSTimeStamp || ''}` : null);
    out.push(F('meaning', 'GPS location recorded',
      `Latitude ${lat}, longitude ${lon}${has(x.GPSHPositioningError) ? ` (stated error ±${String(x.GPSHPositioningError).replace(/\s*m$/, '')} m)` : ''}${gpsT ? `; GPS time ${gpsT} (UTC)` : ''}.`,
      'May support where the device was when the image was captured, if the values are original.',
      'Accuracy varies (GPS, Wi-Fi or cell estimates) and the fields can be edited. It places a device, not a person.',
      { fields: ['GPSLatitude', 'GPSLongitude', 'GPSDateTime'] }));
    if (gpsT && dto) {
      const g = exifTime(String(gpsT).replace(/-/g, ':').replace(/Z$/, '') + 'Z');
      if (g) {
        const diffH = ((offset ? Date.parse(dto.local.replace(' ', 'T') + (offset.length === 6 ? offset : 'Z')) : dto.ms) - g.ms) / 3600000;
        out.push(F('corroboration', 'GPS time vs camera clock',
          `Camera time ${dto.local}${offset ? ` (${offset})` : ''}; GPS time ${g.local} UTC; difference ${diffH.toFixed(2)} h.`,
          offset ? 'Consistent if the difference is close to zero once the offset is applied.' : `A whole-hour difference usually reflects the device's time zone (here about UTC${diffH >= 0 ? '+' : ''}${Math.round(diffH)}).`,
          'Both values come from the same file, so they are not independent confirmation of the time.', { fields: ['GPSDateTime', 'DateTimeOriginal'] }));
      }
    }
  } else {
    out.push(F('meaning', 'No GPS location', 'GPS fields are missing.',
      'The file alone does not record where it was taken.',
      'Location is often off by default or stripped by messaging and social media apps; absence is not evidence of tampering.', { fields: ['GPSLatitude'] }));
  }
  if (has(x.ThumbnailLength) || has(x.ThumbnailOffset)) {
    out.push(F('integrity', 'Embedded thumbnail present',
      'The file carries a small preview image.', 'If the thumbnail matches the main image, it is consistent with no later content edit.',
      'Some editors do not update thumbnails. Compare the thumbnail with the main image rather than assuming either way.', { fields: ['ThumbnailImage'] }));
  }
  return out;
}

function documentFindings(ev) {
  const s = ev.specific; if (!s) return [];
  const p = s.props; const out = [];
  out.push(F('source', 'Application that wrote the file',
    `${p.application || 'Unknown application'}${p.appVersion ? ` version ${p.appVersion}` : ''}${p.template ? `, template ${p.template}` : ''}.`,
    'The last program to save the file and the template it started from.',
    'Template and application values can be inherited or rewritten by other software.', { fields: ['application', 'template'] }));
  if (has(p.creator) || has(p.lastModifiedBy)) {
    out.push(F('attribution', 'Author names are app settings, not verified identity',
      `Creator: ${p.creator || '—'}; last modified by: ${p.lastModifiedBy || '—'}.`,
      'These are the names configured in the software (or a template) when the file was created and last saved.',
      'Word sets the author from its configured user name, and the property can be edited. Compare with how the document was actually prepared, shared or revised before attributing authorship.',
      { attention: true, fields: ['creator', 'lastModifiedBy'] }));
  }
  if (p.created && p.modified) {
    const c = Date.parse(p.created), m = Date.parse(p.modified);
    if (c > m) out.push(F('meaning', 'Internal "created" is after "modified"',
      `Created ${p.created}, modified ${p.modified}.`, 'Often a sign that properties were copied, converted or edited by another tool.',
      'Find which software wrote each value before drawing conclusions.', { attention: true, fields: ['created', 'modified'] }));
    else if (c === m) out.push(F('meaning', 'Internal created and modified times are identical',
      `Both ${p.created}.`, 'The file was saved once in its current form, or generated by a tool.',
      'It does not establish that no earlier version existed (for example, "Save As" or a converted copy).', { fields: ['created', 'modified'] }));
    else out.push(F('meaning', 'Internal created and modified times',
      `Created ${p.created}, modified ${p.modified} (stored by the application, usually in UTC).`,
      'When the application recorded first creation and last save of this document.',
      'These come from the computer clock of whoever saved it and travel with the file across copies.', { fields: ['created', 'modified'] }));
  }
  if (has(p.totalTime)) out.push(F('meaning', 'Total editing time is the app\'s own count',
    `Total editing time: ${p.totalTime} minutes; revision ${p.revision || '—'}.`,
    'Roughly how long the file was open for editing in compatible software.',
    'It does not measure how long the work took, and it resets or misses work done in other files or programs.', { fields: ['totalTime', 'revision'] }));
  if (s.trackedChanges || s.comments) out.push(F('corroboration', 'Tracked changes or comments inside the file',
    `${s.trackedChanges} tracked insertions/deletions, ${s.comments} comments.`,
    'The file carries a record of revisions that can be compared with other accounts of how it was drafted.',
    'Reviewer names on changes are also app settings.', { attention: true, fields: ['trackedChanges', 'comments'] }));
  if (s.rsidCount > 1) out.push(F('corroboration', 'Editing-session identifiers (RSIDs)',
    `${s.rsidCount} distinct revision-session IDs in the body.`, 'Word marks text with the editing session that added it; many IDs suggest the text was built over several sessions.',
    'RSIDs are not tied to a person or a time, and copying text between documents carries them along.', { fields: ['rsidCount'] }));
  if (s.hasMacros) out.push(F('integrity', 'File contains macros', 'A VBA project is embedded.', 'The file can run code when opened.', 'Treat with care; macros can alter content and properties.', { attention: true }));
  return out;
}

function pdfFindings(ev) {
  const s = ev.specific; if (!s) return []; const out = [];
  const i = s.info || {};
  out.push(F('source', 'Producer and creator tool',
    `Creator: ${(i.Creator || [s.xmp['xmp:CreatorTool']]).filter(Boolean).join(' / ') || '—'}; Producer: ${(i.Producer || [s.xmp['pdf:Producer']]).filter(Boolean).join(' / ') || '—'}; PDF ${s.version || '?'}.`,
    'The program that authored the content and the one that wrote the PDF (for example Word → "Microsoft: Print To PDF").',
    'These are self-reported strings that any PDF tool can set.', { fields: ['Creator', 'Producer'] }));
  if (s.incrementalSaves > 0) out.push(F('integrity', 'PDF was saved incrementally after creation',
    `${s.eofCount} end-of-file markers: ${s.incrementalSaves} later revision(s) appended to the original.`,
    'Something was added or changed after the first save (annotations, form filling, signatures or edits). Earlier revisions can often be recovered from the file.',
    'Incremental saves are normal for signed or filled forms; they do not show what changed or who changed it.', { attention: true, fields: ['eofCount'] }));
  const cd = (i.CreationDate || [])[0] || s.xmp['xmp:CreateDate']; const md = (i.ModDate || [])[0] || s.xmp['xmp:ModifyDate'];
  if (cd || md) out.push(F('meaning', 'Internal creation and modification dates',
    `Created ${cd || '—'}, modified ${md || '—'}.`, 'When the producing software says it created and last modified the PDF.',
    'Taken from the clock of the computer that wrote it; values without an offset have an unknown time zone.', { fields: ['CreationDate', 'ModDate'] }));
  if ((i.CreationDate || []).length > 1 || (i.Producer || []).length > 1) out.push(F('corroboration', 'More than one set of document info',
    `Found ${(i.CreationDate || []).length} creation dates and ${(i.Producer || []).length} producer values.`,
    'Different revisions recorded different values; the history of the file is visible in its own structure.',
    'Compare each revision before deciding which value describes the event at issue.', { attention: true }));
  if (s.xmp.history) out.push(F('corroboration', 'XMP editing history present',
    s.xmp.history.map((h) => `${h.action} at ${h.when}`).join('; '), 'Adobe-style tools logged these save events in the file.',
    'The history is written by software and can be incomplete or removed.', { fields: ['xmpMM:History'] }));
  if (s.hasSignature) out.push(F('integrity', 'Digital signature present', 'The PDF contains a signature byte range.', 'A valid signature would show the signed revision is unchanged.', 'This tool does not validate the signature or certificate; use a PDF reader that does.', {}));
  if (has((i.Author || [])[0])) out.push(F('attribution', 'Author field is self-reported', `Author: ${i.Author.join(' / ')}.`, 'The name configured in the authoring software.', 'Not verified identity.', { attention: true, fields: ['Author'] }));
  return out;
}

function emailFindings(ev) {
  const s = ev.specific; if (!s) return []; const out = [];
  out.push(F('source', 'Sender-written fields vs server-added trace fields',
    `From: ${s.from || '—'}; Date: ${s.date ? fmt(s.date) : '—'}; ${s.received.length} Received header(s) added by servers; mail client: ${s.xMailer || 'not stated'}.`,
    'From, Date and Subject are written by the sending client. Received lines are added by each server that handled the message, newest first.',
    'Only Received lines from servers you can trust (typically your own provider, at the top) are reliable. Lower lines can be forged by the sender.',
    { fields: ['from', 'date', 'received'] }));
  if (s.received.length) {
    const firstHop = s.received[s.received.length - 1]; const lastHop = s.received[0];
    if (s.date && firstHop.date) {
      const diffMin = (Date.parse(firstHop.date) - Date.parse(s.date)) / 60000;
      out.push(F('meaning', 'Composition time vs first server receipt',
        `Date header ${fmt(s.date)}; earliest Received ${fmt(firstHop.date)} (difference ${diffMin.toFixed(1)} min).`,
        Math.abs(diffMin) < 30 ? 'Consistent with the message being sent shortly after the stated time.' : 'The sending clock and the server clock disagree, or the message was queued or resent.',
        'The Date header comes from the sender\'s clock and can be set to anything; the server time is stronger evidence of transmission.',
        { attention: Math.abs(diffMin) >= 30 || diffMin < -5, fields: ['date', 'received'] }));
    }
    if (lastHop.date) out.push(F('meaning', 'Final delivery time', `Top Received header: ${fmt(lastHop.date)}.`, 'When the recipient\'s server says it accepted the message.', 'Shows server receipt, not when it was read.', { fields: ['received'] }));
  }
  if (s.returnPath && s.from && !s.from.toLowerCase().includes(s.returnPath.replace(/[<>]/g, '').toLowerCase())) {
    out.push(F('integrity', 'Return-Path differs from From',
      `Return-Path ${s.returnPath} vs From ${s.from}.`, 'Bounce address differs from the displayed sender; normal for mailing services, also seen in spoofing.',
      'Not by itself evidence of spoofing.', { attention: true, fields: ['returnPath', 'from'] }));
  }
  out.push(F('integrity', 'Authentication results (SPF / DKIM / DMARC)',
    s.auth.length ? s.auth.map((a) => a.replace(/\s+/g, ' ').slice(0, 300)).join(' | ') : `No authentication results header${s.dkim ? ' (a DKIM signature is present but was not evaluated here)' : ''}.`,
    s.auth.length ? 'The receiving server\'s own check of whether the sending domain authorised this message.' : 'The file does not record whether the sending domain was verified.',
    'A pass verifies the domain, not the person who typed the message.', { attention: !s.auth.length || s.auth.some((a) => /fail|softfail|none/i.test(a)), fields: ['auth'] }));
  out.push(F('attribution', 'An address is not a person',
    `Message-ID ${s.messageId || '—'}${s.inReplyTo ? `; in reply to ${s.inReplyTo}` : ''}.`,
    'Headers can link this message to an account and to a conversation thread.',
    'Linking it to the person who wrote it needs evidence of who had access to the account or device at the time.', { attention: true, fields: ['from', 'messageId'] }));
  if (s.attachments.length) out.push(F('corroboration', 'Attachments fingerprinted',
    s.attachments.map((a) => `${a.filename || 'unnamed'} (${a.contentType}, SHA-256 ${a.sha256.slice(0, 16)}…)`).join('; '),
    'Each attachment can be matched against files found elsewhere in the case.', 'A matching hash shows identical content, not who created it.', {}));
  return out;
}

function networkFindings(ev) {
  const s = ev.specific; if (!s) return []; const out = [];
  out.push(F('source', 'Log format and originating systems',
    `${s.format.toUpperCase()} log, ${s.totalLines} lines${s.truncated ? ' (first 5,000 analysed)' : ''}; hosts named: ${s.hosts.length ? s.hosts.slice(0, 8).join(', ') : 'none detected'}.`,
    'Identifies which systems wrote the entries, as far as the file shows.',
    'Record the logging configuration, collector, time range and retention separately; the file rarely states them.', { fields: ['format', 'hosts'] }));
  const kinds = Object.entries(s.timeKinds).map(([k, n]) => `${n} ${k}`).join(', ');
  out.push(F('meaning', 'Time basis of entries',
    `${s.withTime} of ${s.rows.length} entries carry a timestamp (${kinds || 'none'}); ${s.withZone} include a time zone. ${s.first ? `Range ${fmt(s.first)} to ${fmt(s.last)}.` : 'No absolute range can be computed from these timestamps.'}`,
    'Entries can be ordered within this log.',
    `${s.timeKinds.syslog ? 'Classic syslog timestamps have no year and no time zone. ' : ''}Distinguish the time the originating device recorded from when a collector received it, and allow for clock drift between systems before aligning with other records.`,
    { attention: s.withZone < s.withTime || !!s.timeKinds.syslog, fields: ['time'] }));
  if (s.duplicateLines) out.push(F('corroboration', 'Repeated entries look like forwarded copies',
    `${s.duplicateLines} lines repeat another entry apart from a collector prefix.`,
    'Copies help preserve the record.', 'A forwarded copy is the same observation, not independent confirmation.', { attention: true }));
  if (s.ips.length) out.push(F('attribution', 'IP addresses point to connections, not people',
    `Most frequent: ${s.ips.slice(0, 6).map((i) => `${i.ip} (${i.count}${i.private ? ', private' : ''})`).join(', ')}.`,
    'May tie activity to a network, device or session.',
    'Addresses can be shared or translated (NAT, VPN, public Wi-Fi, carrier-grade NAT). Linking to a person requires evidence of who had access at that time.',
    { attention: true, fields: ['ips'] }));
  out.push(F('integrity', 'Missing entries need context',
    'Gaps or absent events cannot be read from the file alone.', 'Nothing about absence yet.',
    'Before relying on a missing entry, confirm the event would have been logged and that retention covered the period.', {}));
  return out;
}

function analyzeEvidence(ev) {
  const per = { photo: photoFindings, document: documentFindings, pdf: pdfFindings, email: emailFindings, network: networkFindings }[ev.type];
  return [...(per ? per(ev) : []), ...fsFindings(ev)];
}

// Cross-evidence checks across the whole case.
function caseFindings(evidence) {
  const out = [];
  const byHash = {};
  for (const e of evidence) (byHash[e.sha256] = byHash[e.sha256] || []).push(e.name);
  for (const names of Object.values(byHash)) if (names.length > 1) out.push(F('corroboration', 'Identical files in the case',
    names.join(', '), 'These are byte-for-byte the same file.', 'Two copies count as one source, not two confirmations.', { attention: true }));
  const models = {};
  for (const e of evidence) if (e.type === 'photo' && e.exif && e.exif.Model) (models[e.exif.Model] = models[e.exif.Model] || []).push(e.name);
  for (const [m, names] of Object.entries(models)) if (names.length > 1) out.push(F('corroboration', `Several photos from the same camera model (${m})`,
    names.join(', '), 'Consistent with one device, if other evidence supports it.', 'Same model is not the same device.', {}));
  return out;
}

// Timeline events from every piece of evidence, each labelled with its source and basis.
function timelineEvents(evidence) {
  const ev = [];
  const push = (e, when, label, basis) => { if (when) ev.push({ when, label, basis, evidenceId: e.id, name: e.name }); };
  for (const e of evidence) {
    const x = e.exif || {};
    const dto = exifTime(x.DateTimeOriginal);
    const off = x.OffsetTimeOriginal || (dto && dto.offset);
    if (dto) push(e, off ? new Date(Date.parse(dto.local.replace(' ', 'T') + off)).toISOString() : dto.local + ' (no offset)', 'Photo captured (DateTimeOriginal)', off ? 'camera clock + offset' : 'camera clock, zone unknown');
    if (x.GPSDateTime) push(e, String(x.GPSDateTime).replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T').replace(/Z?$/, 'Z'), 'GPS fix', 'GPS (UTC)');
    if (e.type === 'document' && e.specific) { push(e, e.specific.props.created, 'Document created (internal)', 'author\'s computer clock'); push(e, e.specific.props.modified, 'Document last saved (internal)', 'author\'s computer clock'); }
    if (e.type === 'pdf' && e.specific) { const i = e.specific.info || {}; push(e, (i.CreationDate || [])[0], 'PDF created (internal)', 'producer\'s clock'); push(e, (i.ModDate || [])[0], 'PDF modified (internal)', 'producer\'s clock'); }
    if (e.type === 'email' && e.specific) { push(e, e.specific.date, 'Email Date header', 'sender\'s clock'); e.specific.received.forEach((r) => push(e, r.date, `Email received by server (hop ${r.hop})`, 'server clock')); }
    if (e.type === 'network' && e.specific) { push(e, e.specific.first, 'First log entry', 'logging system clock'); push(e, e.specific.last, 'Last log entry', 'logging system clock'); }
    push(e, e.fs.modified, 'File modified (this copy)', 'file system');
    push(e, e.fs.created, 'File created on this volume', 'file system');
  }
  const key = (w) => { const p = Date.parse(String(w).replace(' (no offset)', '').replace(' ', 'T')); return isNaN(p) ? Infinity : p; };
  return ev.sort((a, b) => key(a.when) - key(b.when));
}

module.exports = { analyzeEvidence, caseFindings, timelineEvents };

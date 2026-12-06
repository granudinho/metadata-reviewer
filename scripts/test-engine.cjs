const path = require('path'); const fs = require('fs');
const { analyzeFile, closeExiftool } = require('../electron/extract.cjs');
const { analyzeEvidence, caseFindings, timelineEvents } = require('../electron/findings.cjs');
const { encryptCase, decryptCase } = require('../electron/casefile.cjs');
(async () => {
  const dir = path.join(__dirname, '..', 'demo'); const evs = [];
  for (const f of fs.readdirSync(dir)) {
    const ev = await analyzeFile(path.join(dir, f)); ev.id = f; ev.addedAt = new Date().toISOString(); evs.push(ev);
    const fd = analyzeEvidence(ev);
    console.log(`\n== ${f} [${ev.type}] exif:${Object.keys(ev.exif).length} specErr:${ev.specificError} exifErr:${ev.exifError}`);
    for (const x of fd) console.log(` ${x.attention ? '!' : ' '} ${x.q.padEnd(13)} ${x.title} :: ${x.observed.slice(0, 110)}`);
  }
  console.log('\nCASE:', caseFindings(evs).map((x) => x.title));
  console.log('TIMELINE:', timelineEvents(evs).slice(0, 12).map((t) => `${t.when} | ${t.label} | ${t.name}`).join('\n'));
  const enc = await encryptCase({ hello: 'world', evs: evs.length }, 'correct horse');
  console.log('roundtrip', JSON.stringify(await decryptCase(enc, 'correct horse')));
  try { await decryptCase(enc, 'wrong'); } catch (e) { console.log('wrong pass ->', e.message); }
  await closeExiftool();
})();

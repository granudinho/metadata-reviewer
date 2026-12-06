const path = require('path'); const fs = require('fs');
const { analyzeFile, closeExiftool } = require('../electron/extract.cjs');
const { detectConnections } = require('../electron/connections.cjs');
(async () => {
  const dir = path.join(__dirname, '..', 'demo'); const evs = [];
  for (const f of fs.readdirSync(dir)) { const ev = await analyzeFile(path.join(dir, f)); ev.id = f; evs.push(ev); }
  for (const l of detectConnections(evs)) console.log(`[${l.relation}/${l.independence}] ${l.a} <-> ${l.b}: ${l.title}\n    ${l.observed}`);
  await closeExiftool();
})();

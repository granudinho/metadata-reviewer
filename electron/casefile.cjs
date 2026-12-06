// Encrypted case file (.mrcase). Nothing is stored anywhere else: no database,
// no server, no app data. The passphrase is never written to disk.
//
// Format: a small JSON envelope
//   { format: "metadata-reviewer-case", version: 1,
//     kdf: { name: "scrypt", N, r, p, salt }, cipher: "aes-256-gcm", iv, tag, data }
// where data is the AES-256-GCM ciphertext of the case JSON (all base64).
const crypto = require('crypto');
const fs = require('fs');

const KDF = { N: 2 ** 17, r: 8, p: 1 };
const MAXMEM = 256 * 1024 * 1024;

function deriveKey(passphrase, salt, kdf = KDF) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(passphrase, salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key))));
}

async function encryptCase(caseObj, passphrase) {
  const salt = crypto.randomBytes(16); const iv = crypto.randomBytes(12);
  const key = await deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const aad = Buffer.from('metadata-reviewer-case:v1');
  cipher.setAAD(aad);
  const data = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(caseObj), 'utf8')), cipher.final()]);
  key.fill(0);
  return JSON.stringify({ format: 'metadata-reviewer-case', version: 1, kdf: { name: 'scrypt', ...KDF, salt: salt.toString('base64') },
    cipher: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
}

async function decryptCase(text, passphrase) {
  let env;
  try { env = JSON.parse(text); } catch { throw new Error('This is not a Metadata Reviewer case file.'); }
  if (env.format !== 'metadata-reviewer-case') throw new Error('This is not a Metadata Reviewer case file.');
  const key = await deriveKey(passphrase, Buffer.from(env.kdf.salt, 'base64'), env.kdf);
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'));
    d.setAAD(Buffer.from('metadata-reviewer-case:v1'));
    d.setAuthTag(Buffer.from(env.tag, 'base64'));
    const plain = Buffer.concat([d.update(Buffer.from(env.data, 'base64')), d.final()]);
    return JSON.parse(plain.toString('utf8'));
  } catch {
    throw new Error('Wrong passphrase, or the case file has been changed or damaged.');
  } finally { key.fill(0); }
}

async function saveCase(file, caseObj, passphrase) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, await encryptCase(caseObj, passphrase), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
async function openCase(file, passphrase) { return decryptCase(fs.readFileSync(file, 'utf8'), passphrase); }

module.exports = { encryptCase, decryptCase, saveCase, openCase };

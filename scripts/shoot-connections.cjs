// Smoke test for the Connections feature: demo case -> connections view -> confirm -> claim -> report.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
require('../electron/main.cjs');
const out = process.env.SHOT_DIR || '/tmp/shots2'; fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  await wait(2500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') console.log('CONSOLE', e.message); });
  const js = (s) => wc.executeJavaScript(s);
  const shot = async (n) => { await wait(700); fs.writeFileSync(path.join(out, n + '.png'), (await wc.capturePage()).toPNG()); console.log('shot', n); };
  const click = (text, sel = 'button') => js(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.includes(${JSON.stringify(text)}));if(b){b.click();return true}return false})()`);
  await click('Try the demo'); await wait(9000);
  await shot('01-dashboard');
  await click('Connections', '.nav'); await wait(800); await shot('02-connections');
  console.log('cards', await js(`document.querySelectorAll('.main .card').length`));
  // confirm the email<->proxy pair (IP + time)
  await js(`(()=>{const c=[...document.querySelectorAll('.main .card')].find(c=>c.textContent.includes('delivery-confirmation.eml')&&c.textContent.includes('proxy-export.csv')&&[...c.querySelectorAll('button')].some(b=>b.textContent==='Confirm'));c.scrollIntoView();[...c.querySelectorAll('button')].find(b=>b.textContent==='Confirm').click()})()`);
  await wait(600); await shot('03-confirmed');
  await js(`document.querySelector('.main').scrollTo(0,0)`);
  await js(`[...document.querySelectorAll('svg g')].find(g=>g.textContent.includes('IMG_4471.jpg'))?.dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await wait(600); await shot('04-focus-photo');
  await click('Link evidence by hand'); await wait(400); await shot('05-manual');
  await click('Cancel');
  await click('Claims', '.nav'); await click('Write the first claim'); await wait(500);
  await js(`(()=>{const t=document.querySelector('textarea');const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;set.call(t,'The delivery email was sent from the dealer office network at about 5:40 PM CDT.');t.dispatchEvent(new Event('input',{bubbles:true}));[...document.querySelectorAll('.chip')].find(c=>c.textContent.includes('delivery-confirmation.eml')).click();[...document.querySelectorAll('.chip')].find(c=>c.textContent.includes('proxy-export.csv')).click();})()`);
  await wait(500);
  await js(`[...document.querySelectorAll('.qblock')].find(q=>q.textContent.includes('Corroboration')).scrollIntoView()`);
  await shot('06-claim-corroboration');
  await js(`[...[...document.querySelectorAll('.qblock')].find(q=>q.textContent.includes('Corroboration')).querySelectorAll('button')].find(b=>b.textContent==='Add').click()`);
  await wait(500); await shot('07-claim-added');
  await click('Save draft'); await wait(500);
  await click('Evidence', '.nav'); await js(`[...document.querySelectorAll('tr.click')].find(r=>r.textContent.includes('.eml')).click()`); await wait(600); await click('Connections (', '.tab'); await shot('08-inspector-links');
  await click('Report', '.nav'); await wait(1200);
  const hasSection = await js(`document.querySelector('iframe.report').srcdoc.includes('Connections between exhibits')`);
  console.log('report has connections section:', hasSection);
  app.exit(0);
});

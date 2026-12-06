const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('mr', {
  pickEvidence: () => ipcRenderer.invoke('pick-evidence'),
  analyze: (paths) => ipcRenderer.invoke('analyze', paths),
  pathForFile: (file) => webUtils.getPathForFile(file),
  findings: (evidence) => ipcRenderer.invoke('findings', evidence),
  caseFindings: (evidence) => ipcRenderer.invoke('case-findings', evidence),
  timeline: (evidence) => ipcRenderer.invoke('timeline', evidence),
  connections: (evidence) => ipcRenderer.invoke('connections', evidence),
  verifyHash: (path) => ipcRenderer.invoke('verify-hash', path),
  hashText: (text) => ipcRenderer.invoke('hash-text', text),
  saveCaseAs: (caseObj, passphrase, suggested) => ipcRenderer.invoke('save-case-as', caseObj, passphrase, suggested),
  saveCase: (file, caseObj, passphrase) => ipcRenderer.invoke('save-case', file, caseObj, passphrase),
  openCase: (passphrase) => ipcRenderer.invoke('open-case', passphrase),
  pickCaseFile: () => ipcRenderer.invoke('pick-case-file'),
  openCaseFile: (file, passphrase) => ipcRenderer.invoke('open-case-file', file, passphrase),
  exportReport: (html, suggested) => ipcRenderer.invoke('export-report', html, suggested),
  loadDemo: () => ipcRenderer.invoke('load-demo'),
});

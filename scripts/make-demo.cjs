// Builds fictional sample evidence for the demo case. All names and data are invented.
const fs = require('fs'); const JSZip = require('jszip');
(async () => {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>');
  z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>');
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p w:rsidR="00A1B2C3"><w:r><w:t>Vehicle sale agreement (sample). Buyer agrees to pay the stated price on delivery.</w:t></w:r></w:p><w:p w:rsidR="00D4E5F6"><w:ins w:id="1" w:author="R. Alvarez" w:date="2019-05-16T10:02:00Z"><w:r><w:t>Delivery date: May 14, 2019.</w:t></w:r></w:ins></w:p><w:p w:rsidR="00F7A8B9"><w:del w:id="2" w:author="R. Alvarez" w:date="2019-05-16T10:03:00Z"><w:r><w:delText>Delivery date: May 21, 2019.</w:delText></w:r></w:del></w:p></w:body></w:document>');
  z.file('word/comments.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0" w:author="J. Doe" w:date="2019-05-16T10:05:00Z"><w:p><w:r><w:t>Check the date with the dealer.</w:t></w:r></w:p></w:comment></w:comments>');
  z.file('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Sale agreement</dc:title><dc:creator>Dealer Office PC</dc:creator><cp:lastModifiedBy>R. Alvarez</cp:lastModifiedBy><cp:revision>7</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2019-05-16T09:40:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2019-05-16T10:06:00Z</dcterms:modified></cp:coreProperties>');
  z.file('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Template>DealerContract.dotx</Template><TotalTime>11</TotalTime><Pages>1</Pages><Words>24</Words><Application>Microsoft Office Word</Application><AppVersion>16.0000</AppVersion><Company>Sample Motors</Company></Properties>');
  fs.writeFileSync('demo/sale-agreement.docx', await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

  // Minimal PDF with one incremental update appended (as when a form is filled or signed later).
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Title (Invoice 2019-0514) /Author (Sample Motors Billing) /Creator (Microsoft Word) /Producer (Microsoft: Print To PDF) /CreationDate (D:20190514173500-05\'00\') /ModDate (D:20190514173500-05\'00\') >>'];
  const stream = 'BT /F1 18 Tf 72 700 Td (Invoice 2019-0514 - SAMPLE) Tj ET';
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let pdf = '%PDF-1.7\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  let xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const upd = pdf.length;
  pdf += `6 0 obj\n<< /Title (Invoice 2019-0514) /Author (Sample Motors Billing) /Creator (Microsoft Word) /Producer (Adobe Acrobat Pro 2020) /CreationDate (D:20190514173500-05'00') /ModDate (D:20190603111800-05'00') >>\nendobj\n`;
  const x2 = pdf.length;
  pdf += `xref\n6 1\n${String(upd).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R /Prev ${xref} >>\nstartxref\n${x2}\n%%EOF\n`;
  fs.writeFileSync('demo/invoice-2019-0514.pdf', pdf, 'latin1');

  fs.writeFileSync('demo/delivery-confirmation.eml', [
    'Return-Path: <bounce-77@mailer.samplemotors-mail.example>',
    'Received: from mx.recipient.example (mx.recipient.example [198.51.100.20])',
    '\tby inbox.recipient.example with ESMTPS id q1; Tue, 14 May 2019 22:40:11 +0000',
    'Authentication-Results: mx.recipient.example; spf=pass smtp.mailfrom=samplemotors-mail.example; dkim=pass header.d=samplemotors.example; dmarc=pass',
    'Received: from out.samplemotors-mail.example (out.samplemotors-mail.example [203.0.113.45])',
    '\tby mx.recipient.example with ESMTP id r2; Tue, 14 May 2019 22:40:09 +0000',
    'Received: from office-pc (unknown [192.168.1.23])',
    '\tby out.samplemotors-mail.example with ESMTPSA id s3; Tue, 14 May 2019 17:40:05 -0500',
    'DKIM-Signature: v=1; a=rsa-sha256; d=samplemotors.example; s=sel1; h=from:to:subject:date; bh=abc=; b=def=',
    'From: Sample Motors <sales@samplemotors.example>',
    'To: J. Doe <jdoe@recipient.example>',
    'Subject: Delivery confirmation - SAMPLE',
    'Date: Tue, 14 May 2019 17:39:58 -0500',
    'Message-ID: <20190514223958.1234@samplemotors.example>',
    'X-Mailer: Microsoft Outlook 16.0',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'This message confirms delivery of the vehicle today. (Fictional sample for demonstration.)',
    ''].join('\r\n'));

  const fw = [];
  const base = Date.UTC(2019, 4, 14, 22, 20, 0);
  for (let i = 0; i < 14; i++) {
    const t = new Date(base + i * 97000);
    const mon = 'May'; const d = String(t.getUTCDate()).padStart(2, ' ');
    const hms = t.toISOString().slice(11, 19);
    const src = i % 3 === 0 ? '192.168.1.23' : '192.168.1.40';
    const line = `${mon} ${d} ${hms} fw01 kernel: ACCEPT IN=lan OUT=wan SRC=${src} DST=203.0.113.${10 + (i % 4)} PROTO=TCP SPT=${50000 + i} DPT=443`;
    fw.push(line);
    if (i === 4 || i === 9) fw.push(`<134>${mon} ${d} ${hms} collector01 ${line}`); // forwarded copy
  }
  fs.writeFileSync('demo/firewall-fw01.log', fw.join('\n') + '\n');
  const proxy = ['timestamp,client_ip,user,method,url,status,bytes'];
  for (let i = 0; i < 10; i++) {
    const t = new Date(base + 45000 + i * 120000).toISOString();
    proxy.push(`${t},${i % 2 ? '192.168.1.40' : '192.168.1.23'},${i % 2 ? '-' : 'office'},GET,https://portal.example/upload/${i},200,${1000 + i * 37}`);
  }
  fs.writeFileSync('demo/proxy-export.csv', proxy.join('\n') + '\n');
})();

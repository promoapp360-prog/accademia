// Generatore PDF minimale per l'attestato (A4 orizzontale, logo JPEG + testo Helvetica).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOGO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/img/logo-512.jpg');

// Larghezze Helvetica (AFM) per i caratteri 32..126; le lettere accentate usano la lettera base
const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];

function textWidth(s, size, bold) {
  let w = 0;
  for (const ch of s.normalize('NFD').replace(/[̀-ͯ]/g, '')) {
    const c = ch.charCodeAt(0); w += (c >= 32 && c <= 126 ? W[c - 32] : 556);
  }
  return (w / 1000) * size * (bold ? 1.06 : 1);
}

function pdfString(s) {
  // WinAnsi (latin1) con escape dei caratteri speciali
  const latin = Buffer.from(s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/–/g, '-'), 'latin1').toString('latin1');
  return '(' + latin.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)') + ')';
}

function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xc3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), cs: { 1: '/DeviceGray', 4: '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' }[buf[i + 9]] || '/DeviceRGB' };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error('JPEG non valido');
}

export function certificatePdf({ studentName, courseTitle, dateText, code, academyName, teacherName, signatureJpeg = null, texts = {} }) {
  const PW = 842; const PH = 595;
  const logo = fs.readFileSync(LOGO);
  const { w, h, cs } = jpegSize(logo);
  const ops = [];
  const center = (text, y, size, bold = false, rgb = '0.1 0.1 0.1') => {
    const x = (PW - textWidth(text, size, bold)) / 2;
    ops.push(`BT ${rgb} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y} Td ${pdfString(text)} Tj ET`);
  };
  ops.push('0 0 0 rg 0 425 842 170 re f'); // fascia nera superiore
  ops.push('q 150 0 0 150 346 435 cm /Im1 Do Q');
  ops.push('0.95 0.67 0.73 RG 2 w 60 40 722 370 re S');
  center(texts.heading || 'ATTESTATO DI COMPLETAMENTO', 370, 24, true, '0.55 0.25 0.33');
  center(texts.intro || 'Si attesta che', 330, 14);
  center(studentName, 292, 28, true);
  center(texts.middle || 'ha completato il percorso formativo', 255, 14);
  center(courseTitle, 220, 20, true);
  center(`in data ${dateText}`, 188, 13);
  let sig = null;
  if (signatureJpeg) {
    try {
      const d = jpegSize(signatureJpeg);
      const scale = Math.min(170 / d.w, 60 / d.h);
      sig = { ...d, dw: d.w * scale, dh: d.h * scale };
      ops.push(`q ${sig.dw.toFixed(1)} 0 0 ${sig.dh.toFixed(1)} ${(631 - sig.dw / 2).toFixed(1)} 123 cm /Im2 Do Q`);
    } catch { sig = null; }
  }
  ops.push(`0.3 0.3 0.3 RG 1 w 541 120 m 721 120 l S`);
  ops.push(`BT 0.2 0.2 0.2 rg /F1 11 Tf ${(631 - textWidth(teacherName, 11) / 2).toFixed(1)} 104 Td ${pdfString(teacherName)} Tj ET`);
  ops.push(`BT 0.35 0.35 0.35 rg /F1 9 Tf 90 104 Td ${pdfString('Codice attestato: ' + code)} Tj ET`);
  center((texts.footer || 'Documento rilasciato da {academy} a conferma della formazione svolta.').replace('{academy}', academyName), 70, 9, false, '0.4 0.4 0.4');
  center('Non costituisce titolo, qualifica o certificazione ufficiale.', 58, 9, false, '0.4 0.4 0.4');
  const content = Buffer.from(ops.join('\n'), 'latin1');

  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Im1 6 0 R${sig ? ' /Im2 8 0 R' : ''} >> >> /Contents 7 0 R >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  objs.push({ dict: `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.length} >>`, stream: logo });
  objs.push({ dict: `<< /Length ${content.length} >>`, stream: content });
  if (sig) objs.push({ dict: `<< /Type /XObject /Subtype /Image /Width ${sig.w} /Height ${sig.h} /ColorSpace ${sig.cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${signatureJpeg.length} >>`, stream: signatureJpeg });
  objs.push(`<< /Title ${pdfString('Attestato - ' + courseTitle)} /Producer (Mary Beauty Expert Academy) >>`);

  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let offset = chunks[0].length; const xref = [];
  objs.forEach((o, i) => {
    xref.push(offset);
    const parts = typeof o === 'string'
      ? [Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1')]
      : [Buffer.from(`${i + 1} 0 obj\n${o.dict}\nstream\n`, 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1')];
    for (const p of parts) { chunks.push(p); offset += p.length; }
  });
  let tail = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const x of xref) tail += String(x).padStart(10, '0') + ' 00000 n \n';
  tail += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  chunks.push(Buffer.from(tail, 'latin1'));
  return Buffer.concat(chunks);
}

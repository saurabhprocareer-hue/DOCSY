// Minimal .docx -> HTML importer with zero dependencies.
// Reads the zip central directory, inflates word/document.xml, and maps paragraphs,
// Heading1-3 styles, list paragraphs, and bold/italic/underline runs.
const zlib = require('node:zlib');

function readZipEntry(buf, wanted) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a valid .docx (zip) file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    if (name === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      if (method === 0) return data;
      if (method === 8) return zlib.inflateRawSync(data);
      throw new Error('Unsupported zip compression');
    }
    p += 46 + nlen + xlen + clen;
  }
  throw new Error('word/document.xml not found in .docx');
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function docxToHtml(buf) {
  const xml = readZipEntry(buf, 'word/document.xml').toString('utf8');
  const out = []; let inList = false;
  for (const [, para] of xml.matchAll(/<w:p[ >]([\s\S]*?)<\/w:p>/g)) {
    const style = (para.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
    const isList = /<w:numPr>/.test(para) || /List/i.test(style);
    let text = '';
    for (const [, run] of para.matchAll(/<w:r[ >]([\s\S]*?)<\/w:r>/g)) {
      let t = [...run.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => esc(unxml(m[1]))).join('');
      if (/<w:tab\/>/.test(run)) t = ' ' + t;
      if (!t) continue;
      if (/<w:b(?:\s+w:val="(?:1|true)")?\s*\/>/.test(run)) t = `<strong>${t}</strong>`;
      if (/<w:i(?:\s+w:val="(?:1|true)")?\s*\/>/.test(run)) t = `<em>${t}</em>`;
      if (/<w:u\s+w:val="(?!none)/.test(run)) t = `<u>${t}</u>`;
      text += t;
    }
    const h = style.match(/^(?:Heading|heading)\s?([1-3])$/) || (style === 'Title' ? [0, '1'] : null);
    if (isList) { if (!inList) { out.push('<ul>'); inList = true; } out.push(`<li>${text}</li>`); continue; }
    if (inList) { out.push('</ul>'); inList = false; }
    if (h) out.push(`<h${h[1]}>${text}</h${h[1]}>`);
    else if (text) out.push(`<p>${text}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('') || '<p></p>';
}

module.exports = { docxToHtml, readZipEntry };

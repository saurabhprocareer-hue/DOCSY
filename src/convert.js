// Converts uploaded plain text / Markdown into editor HTML. Small subset on purpose:
// headings, bold/italic, bullet & numbered lists, paragraphs.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/__(.+?)__/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
  .replace(/`(.+?)`/g, '<code>$1</code>');

function markdownToHtml(md) {
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = []; let list = null; let para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of lines) {
    let m;
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { flushPara(); closeList(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); }
    else if ((m = line.match(/^\s*[-*+]\s+(.*)$/)) || (m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      flushPara();
      const kind = /^\s*\d/.test(line) ? 'ol' : 'ul';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if (!line.trim()) { flushPara(); closeList(); }
    else { closeList(); para.push(line); }
  }
  flushPara(); closeList();
  return out.join('') || '<p></p>';
}

function textToHtml(text) {
  return String(text).replace(/\r\n?/g, '\n').split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('') || '<p></p>';
}

// Editor HTML -> Markdown for export (inverse of the subset above).
function htmlToMarkdown(html) {
  let s = String(html);
  s = s.replace(/<h([1-3])>([\s\S]*?)<\/h\1>/g, (_, n, t) => `\n${'#'.repeat(+n)} ${t}\n\n`);
  s = s.replace(/<ol>([\s\S]*?)<\/ol>/g, (_, inner) => { let i = 0; return '\n' + inner.replace(/<li>([\s\S]*?)<\/li>/g, (_, t) => `${++i}. ${t}\n`) + '\n'; });
  s = s.replace(/<ul>([\s\S]*?)<\/ul>/g, (_, inner) => '\n' + inner.replace(/<li>([\s\S]*?)<\/li>/g, (_, t) => `- ${t}\n`) + '\n');
  s = s.replace(/<(strong|b)>([\s\S]*?)<\/\1>/g, '**$2**').replace(/<(em|i)>([\s\S]*?)<\/\1>/g, '*$2*')
       .replace(/<u>([\s\S]*?)<\/u>/g, '<u>$1</u>').replace(/<code>([\s\S]*?)<\/code>/g, '`$1`')
       .replace(/<br>/g, '\n').replace(/<\/(p|div|blockquote)>/g, '\n\n').replace(/<(?!\/?u>)[^>]+>/g, '');
  s = s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  return s.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

module.exports = { markdownToHtml, textToHtml, htmlToMarkdown };

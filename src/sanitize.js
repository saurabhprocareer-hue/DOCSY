// Allowlist HTML sanitizer: keeps only formatting tags the editor produces, drops ALL attributes.
// Editor content is the only HTML we store, so a strict allowlist is simpler and safer than a blocklist.
const ALLOWED = new Set(['p','br','b','strong','i','em','u','h1','h2','h3','ul','ol','li','blockquote','div','span','code','pre']);
const DROP_WITH_CONTENT = new Set(['script','style','iframe','object','embed','template','noscript']);

function sanitizeHtml(input) {
  let html = String(input ?? '');
  for (const tag of DROP_WITH_CONTENT) {
    html = html.replace(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}\\s*>`, 'gi'), '');
  }
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  return html.replace(/<\s*(\/?)\s*([a-zA-Z0-9]+)\b[^>]*>/g, (_, slash, name) => {
    const t = name.toLowerCase();
    if (!ALLOWED.has(t)) return '';
    return t === 'br' ? '<br>' : `<${slash}${t}>`;
  }).replace(/<(?![a-z/])/gi, '&lt;');
}

module.exports = { sanitizeHtml };

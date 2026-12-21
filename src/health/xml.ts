// A small streaming tag scanner for Apple Health export.xml.
// The file can be over a gigabyte, so it is fed in text chunks; only tags are reported,
// text between tags is ignored (the export keeps all data in attributes).
// Attributes are left as a string: most records are skipped after a cheap look at one attribute.

export interface Tag {
  name: string;
  attrText: string;      // everything after the name, e.g. ` type="..." value="5"`
  closing: boolean;      // </Name>
  selfClosing: boolean;  // <Name ... />
}

export class TagScanner {
  private rest = '';

  /** Feed the next text chunk; calls onTag for every complete tag in it. */
  push(text: string, onTag: (tag: Tag) => void): void {
    const buf = this.rest + text;
    let pos = 0;
    for (;;) {
      const open = buf.indexOf('<', pos);
      if (open < 0) { pos = buf.length; break; }
      const close = buf.indexOf('>', open);
      if (close < 0) { pos = open; break; }
      const inner = buf.slice(open + 1, close);
      pos = close + 1;
      const first = inner[0];
      if (first === '?' || first === '!') continue; // declaration, DOCTYPE lines, comment
      onTag(parseTag(inner));
    }
    this.rest = buf.slice(pos);
  }
}

function parseTag(inner: string): Tag {
  const closing = inner[0] === '/';
  const selfClosing = inner[inner.length - 1] === '/';
  const body = inner.slice(closing ? 1 : 0, selfClosing ? -1 : undefined);
  const space = body.search(/\s/);
  return {
    name: space < 0 ? body : body.slice(0, space),
    attrText: space < 0 ? '' : body.slice(space),
    closing,
    selfClosing,
  };
}

/** Value of one attribute, without parsing the others. */
export function attr(attrText: string, key: string): string | undefined {
  const at = attrText.indexOf(` ${key}="`);
  if (at < 0) return undefined;
  const start = at + key.length + 3;
  const value = attrText.slice(start, attrText.indexOf('"', start));
  return value.includes('&') ? decodeEntities(value) : value;
}

const ATTR = /([\w:.-]+)\s*=\s*"([^"]*)"/g;

export function parseAttrs(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of attrText.matchAll(ATTR)) attrs[m[1]] = m[2].includes('&') ? decodeEntities(m[2]) : m[2];
  return attrs;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (all, e: string) => {
    if (e[0] !== '#') return NAMED[e] ?? all;
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return String.fromCodePoint(code);
  });
}

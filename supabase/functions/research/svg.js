// Makes an SVG logo safe. It reads the file and writes a new one with only shapes,
// colours and text from a fixed list, so scripts, event handlers, links to other
// sites and embedded pages cannot get through. Plain JavaScript, so Node can test it.

const SHAPES = ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'use'];
const ELEMENTS = new Set(['svg', 'g', 'defs', 'symbol', 'title', 'desc', 'tspan', 'style', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'stop', 'pattern', ...SHAPES]);
const ATTRIBUTES = new Set(
  ('id class style transform viewBox preserveAspectRatio width height x y x1 y1 x2 y2 cx cy r rx ry fx fy fr d points dx dy rotate textLength lengthAdjust version overflow opacity display visibility ' +
    'fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits color ' +
    'offset stop-color stop-opacity gradientUnits gradientTransform spreadMethod patternUnits patternContentUnits patternTransform font-family font-size font-weight font-style letter-spacing text-anchor dominant-baseline paint-order vector-effect href xlink:href').split(' '),
);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const MAX_TAGS = 20000;
const MAX_DEPTH = 100;

const fail = (text) => {
  throw new Error(text);
};
const code = (n) => (n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)) ? String.fromCodePoint(n) : '');
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (_, e) => {
    if (e[0] === '#') return code(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return Object.hasOwn(ENTITIES, e) ? ENTITIES[e] : fail('This SVG uses entities. Save it as "plain SVG" and try again');
  });
const encode = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Removes everything between two marks. One pass, so a hostile file cannot make it slow. */
function strip(s, from, to) {
  let out = '';
  let at = 0;
  for (let i = s.indexOf(from); i >= 0; i = s.indexOf(from, at)) {
    const end = s.indexOf(to, i + from.length);
    if (end < 0) fail('This SVG is damaged');
    out += s.slice(at, i);
    at = end + to.length;
  }
  return out + s.slice(at);
}

/** CSS that only sets values. Anything that can load or run something is refused. */
function safeCss(css) {
  const flat = strip(css, '/*', '*/');
  if (/[\\@<]|expression|javascript|behavior|-moz-binding|image-set|image\s*\(|src\s*\(/i.test(flat)) return '';
  const urls = flat.match(/url\s*\([^)]*\)?/gi) ?? [];
  return urls.every((u) => /^url\(\s*(['"]?)#[\w:.-]+\1\s*\)$/i.test(u)) ? flat.trim() : '';
}

function attributes(source, name) {
  let out = '';
  const seen = new Set();
  for (const m of source.matchAll(/([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const key = m[1];
    if (!ATTRIBUTES.has(key) || seen.has(key)) continue;
    const value = decode(m[2] ?? m[3]);
    // Links only to a part of the file itself.
    if ((key === 'id' || key === 'class') && !/^[\w:. -]+$/.test(value)) continue;
    if (key.endsWith('href') ? !/^#[\w:.-]+$/.test(value) : value && !safeCss(value)) continue;
    seen.add(key);
    out += ` ${key}="${encode(key === 'style' ? safeCss(value) : value)}"`;
  }
  return name === 'svg' ? { out, seen } : out;
}

/** Returns a clean SVG, or throws an Error with a text that can be shown. */
export function cleanSvg(input) {
  let s = strip(strip(String(input).replace(/^\ufeff/, ''), '<?', '?>'), '<!--', '-->');
  if (/<!ENTITY/i.test(s)) fail('This SVG uses entities. Save it as "plain SVG" and try again');
  s = s.replace(/<!DOCTYPE[^>[]*>/gi, '').trim();
  if (!/^<svg[\s>]/.test(s)) fail('This file is not an SVG');

  const token = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)/y;
  const open = [];
  let skip = 0; // depth inside something that is not on the list
  let out = '';
  let tags = 0;
  let shapes = 0;
  let done = false;
  while (token.lastIndex < s.length) {
    const m = token.exec(s);
    if (!m) fail('This SVG is damaged');
    const [, cdata, closing, name, attrs, self, text] = m;
    if (name === undefined) {
      const raw = cdata ?? decode(text);
      if (done && raw.trim()) fail('This SVG is damaged');
      const parent = open.at(-1);
      if (skip || !parent) continue;
      if (parent === 'style') out += encode(safeCss(raw));
      else if (['text', 'tspan', 'title', 'desc'].includes(parent)) out += encode(raw);
      continue;
    }
    if (done) fail('This SVG is damaged');
    if (++tags > MAX_TAGS) fail('This SVG is too complex for a logo');
    if (closing) {
      if (open.pop() !== name) fail('This SVG is damaged');
      if (skip) skip--;
      else out += `</${name}>`;
      if (!open.length) done = true;
      continue;
    }
    if (open.length >= MAX_DEPTH) fail('This SVG is too complex for a logo');
    if (skip || !ELEMENTS.has(name) || (name === 'svg' && open.length)) {
      if (!self) {
        open.push(name);
        skip++;
      }
      continue;
    }
    if (SHAPES.includes(name)) shapes++;
    if (name === 'svg') {
      const root = attributes(attrs, name);
      if (!root.seen.has('viewBox') && !(root.seen.has('width') && root.seen.has('height'))) fail('This SVG has no size');
      out += `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${root.out}`;
    } else out += `<${name}${attributes(attrs, name)}`;
    out += self ? '/>' : '>';
    if (!self) open.push(name);
    else if (!open.length) done = true;
  }
  if (open.length) fail('This SVG is damaged');
  if (!shapes) fail('This SVG has no shapes. A photo inside an SVG does not work, use the PNG instead');
  return out;
}

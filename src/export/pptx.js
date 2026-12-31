// The customer version as a PowerPoint file: the same content as the page and the PDF.
import { assetUrl } from '../lib/format.js';
import { LABELS, RTL } from '../domain/translate.js';

const NAVY = '123250';
const PAPER = 'F6F6F0';
const CARD = 'FDFDFA';
const LINE = 'D5DAD9';
const MUTE = '526779';
const FONT = 'Poppins';

/** An SVG has no pixels of its own: draw it large, so it stays sharp. */
async function drawing(path) {
  const res = await fetch(assetUrl(path)).catch(() => null);
  if (!res?.ok) return null;
  const url = URL.createObjectURL(await res.blob());
  try {
    const img = Object.assign(new Image(), { src: url });
    await img.decode();
    const ratio = (img.naturalWidth || 300) / (img.naturalHeight || 150);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(ratio >= 1 ? 900 : 900 * ratio), height: Math.round(ratio >= 1 ? 900 / ratio : 900) });
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/png'), ratio };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Photos are WebP, which not every PowerPoint opens: redraw them as PNG. */
async function picture(path) {
  if (/\.svg$/i.test(path ?? '')) return drawing(path);
  if (!path) return null;
  try {
    const res = await fetch(assetUrl(path));
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height };
  } catch {
    return null;
  }
}
function place(slide, pic, x, y, w, h) {
  if (!pic) return;
  const [pw, ph] = pic.ratio > w / h ? [w, w / pic.ratio] : [h * pic.ratio, h];
  slide.addImage({ data: pic.data, x: x + (w - pw) / 2, y: y + (h - ph) / 2, w: pw, h: ph });
}

export async function downloadPresentation(c) {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const t = { ...LABELS, ...c.labels };
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 inch
  pptx.title = `${c.own.name} ${t.compared} ${c.rivals.map((r) => r.name).join(', ')}`;
  pptx.company = 'Giordano Global';
  const rtl = RTL.includes(c.language);
  const text = (o) => ({ fontFace: FONT, color: NAVY, margin: 0, rtlMode: rtl, align: rtl ? 'right' : 'left', valign: 'top', ...o });
  const [logo, ours, ...theirs] = await Promise.all([picture('img/brands/giordano.png'), picture(c.own.image), ...c.rivals.map((r) => picture(r.image))]);

  const logos = await Promise.all(c.rivals.map((r) => picture(r.logo)));

  const cover = pptx.addSlide();
  cover.background = { color: NAVY };
  cover.addShape('rect', { x: 7.6, y: 0, w: 5.73, h: 7.5, fill: { color: CARD } });
  place(cover, ours, 8.1, 1.2, 4.7, 5.1);
  cover.addText(c.own.name, text({ x: 0.8, y: 2.1, w: 6.2, h: 1.5, fontSize: 44, bold: true, color: CARD, valign: 'bottom', fit: 'shrink' }));
  cover.addText(`${t.compared} ${c.rivals.map((r) => r.name).join(', ')}`, text({ x: 0.8, y: 3.75, w: 6.2, h: 1, fontSize: 20, color: CARD, fit: 'shrink' }));
  if (c.message) cover.addText(c.message, text({ x: 0.8, y: 4.9, w: 6.2, h: 1.6, fontSize: 14, color: CARD, fit: 'shrink' }));

  const page = (title) => {
    const s = pptx.addSlide();
    s.background = { color: PAPER };
    s.addText(title, text({ x: 0.8, y: 0.6, w: 10.4, h: 0.8, fontSize: 28, bold: true, valign: 'middle', fit: 'shrink' }));
    place(s, logo, 11.7, 0.5, 0.9, 0.9);
    return s;
  };

  c.rivals.forEach((r, i) => {
    if (!r.points.length) return;
    const s = page(`${c.own.name} ${t.compared} ${r.name}`);
    r.points.forEach((p, n) => {
      const y = 1.85 + n * 1.65;
      if (n) s.addShape('line', { x: 0.8, y: y - 0.2, w: 7.6, h: 0, line: { color: LINE, width: 1 } });
      s.addText(p.title, text({ x: 0.8, y, w: 7.6, h: 0.5, fontSize: 20, bold: true, fit: 'shrink' }));
      s.addText(p.why, text({ x: 0.8, y: y + 0.52, w: 7.6, h: 0.8, fontSize: 14, color: MUTE, fit: 'shrink' }));
    });
    s.addShape('rect', { x: 9, y: 1.85, w: 3.6, h: 4.8, fill: { color: CARD }, line: { color: LINE, width: 1 } });
    place(s, ours, 9.3, 2, 3, 1.75);
    s.addText(c.own.name, text({ x: 9.2, y: 3.78, w: 3.2, h: 0.35, fontSize: 12, bold: true, align: 'center', fit: 'shrink' }));
    if (logos[i]) place(s, logos[i], 9.3, 4.25, 3, 0.45);
    place(s, theirs[i], 9.3, logos[i] ? 4.8 : 4.35, 3, logos[i] ? 1.3 : 1.75);
    s.addText(r.name, text({ x: 9.2, y: 6.15, w: 3.2, h: 0.35, fontSize: 12, align: 'center', fit: 'shrink' }));
  });

  const PER_SLIDE = 9;
  for (let at = 0; at < c.rows.length; at += PER_SLIDE) {
    const s = page(c.own.name);
    const cell = (v, o = {}) => ({ text: v || t.unknown, options: { fontFace: FONT, fontSize: 12, color: v ? NAVY : MUTE, fill: { color: CARD }, rtlMode: rtl, align: rtl ? 'right' : 'left', ...o } });
    const head = (v) => cell(v, { bold: true, color: CARD, fill: { color: NAVY } });
    s.addTable([[head(t.detail), head(c.own.name), ...c.rivals.map((r) => head(r.name))], ...c.rows.slice(at, at + PER_SLIDE).map((r) => [cell(r.name), cell(r.own, { bold: true }), ...r.rivals.map((v) => cell(v))])], {
      x: 0.8, y: 1.75, w: 11.75, colW: [2.75, ...Array(c.rivals.length + 1).fill(9 / (c.rivals.length + 1))], border: { type: 'solid', color: LINE, pt: 1 }, margin: 0.08, valign: 'middle',
    });
    s.addText(`${t.based}, ${c.date}`, text({ x: 0.8, y: 6.95, w: 11.7, h: 0.3, fontSize: 10, color: MUTE }));
  }
  await pptx.writeFile({ fileName: `${c.own.name} comparison.pptx`.replace(/[^\p{L}\p{N} ._-]+/gu, '') });
}

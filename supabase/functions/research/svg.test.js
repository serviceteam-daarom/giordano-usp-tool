import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSvg } from './svg.js';

const wrap = (inner, attrs = 'viewBox="0 0 10 10"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;
const SHAPE = '<path d="M0 0h10v10z"/>';

test('a normal logo stays the same picture', () => {
  const out = cleanSvg(`<?xml version="1.0"?><!-- Illustrator --><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n${wrap('<defs><style>.a{fill:#e02b20}.b{fill:url(#g)}</style><linearGradient id="g"><stop offset="0" stop-color="#123250"/></linearGradient></defs><g class="a" transform="scale(2)"><path d="M0 0h10"/><text x="1">A &amp; B</text></g><use xlink:href="#x"/>')}`);
  for (const part of ['.a{fill:#e02b20}.b{fill:url(#g)}', '<linearGradient id="g">', 'transform="scale(2)"', 'A &amp; B', 'xlink:href="#x"', 'viewBox="0 0 10 10"']) assert.ok(out.includes(part), part);
});

test('nothing that can run or load something gets through', () => {
  const attacks = [
    '<script>alert(1)</script>', '<SCRIPT>alert(1)</SCRIPT>', '<svg:script>alert(1)</svg:script>', '<script href="https://evil.example/x.js"/>', '<g onload="alert(1)"/>', '<g ONLOAD="alert(1)"/>',
    '<a href="javascript:alert(1)"><path d="M0 0"/></a>', '<use href="https://evil.example/x.svg#a"/>', '<use xlink:href="data:image/svg+xml;base64,AAAA"/>', '<use href="&#106;avascript:alert(1)"/>',
    '<image href="https://evil.example/pixel.png"/>', '<foreignObject><iframe src="https://evil.example"/><body onload="alert(1)"/></foreignObject>', '<animate attributeName="href" values="javascript:alert(1)"/>', '<set attributeName="onclick" to="alert(1)"/>',
    '<style>@import url(https://evil.example/a.css);</style>', '<style>.a{fill:url(https://evil.example/a)}</style>', '<style><![CDATA[</style><script>alert(1)</script>]]></style>', '<style>.a{background:u\\72l(https://evil.example)}</style>',
    '<g style="fill:url(//evil.example/a)"/>', '<g fill="url(https://evil.example/a#b)"/>', '<title><![CDATA[<script>alert(1)</script>]]></title>', '<text>&lt;script&gt;alert(1)&lt;/script&gt;</text>', '<g id="&quot; onload=&quot;alert(1)"/>',
    '<g><script>alert(1)</script><path d="M1 1"/></g>', '<svg onload="alert(1)"/>',
  ];
  for (const a of attacks) {
    const out = cleanSvg(wrap(a + SHAPE));
    assert.doesNotMatch(out, /<\/?(\w+:)?(script|foreignObject|iframe|body|image|animate|set|a)[\s>/]|evil|<[^>]*\son\w+=|javascript:|data:|@import/i, a);
    assert.ok(out.endsWith('<path d="M0 0h10v10z"/></svg>'), out);
  }
});

test('files that are not a clean logo are refused with a reason', () => {
  for (const [svg, why] of [
    ['<!DOCTYPE svg [<!ENTITY a "b">]>' + wrap(SHAPE), /entities/],
    [wrap('<text>&foo;</text>'), /entities/],
    ['<html><svg/></html>', /not an SVG/],
    [wrap(SHAPE, ''), /no size/],
    [wrap('<image href="data:image/png;base64,AA"/>'), /no shapes/],
    [wrap('<g>' + SHAPE), /damaged/],
    [wrap(SHAPE) + '<script>alert(1)</script>', /damaged/],
    [wrap('<g a="<"' + SHAPE), /damaged/],
    [wrap('<g>'.repeat(200) + SHAPE + '</g>'.repeat(200)), /too complex/],
  ])
    assert.throws(() => cleanSvg(svg), why, svg.slice(0, 80));
});

test('a hostile file does not make it slow', () => {
  const start = Date.now();
  for (const bad of ['<!--'.repeat(120000), '<g '.repeat(150000), `<g${' '.repeat(500000)}`, `<g ${'a '.repeat(250000)}`, `<style>${'/*'.repeat(200000)}</style>`, `<style>${'url('.repeat(120000)}</style>`]) {
    try {
      cleanSvg(wrap(bad + SHAPE));
    } catch (err) {
      assert.match(err.message, /SVG/);
    }
  }
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
});

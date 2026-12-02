'use strict';
/** Neronote page design: style validation, contrast, CSS safety, templates, slides, images in Markdown. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = name => import(pathToFileURL(path.join(__dirname, '../shared', name)).href);
const IMG = '11111111-2222-3333-4444-555555555555';

test('normalizePageStyle: defaults, valid values, rejects bad ones', async () => {
  const { normalizePageStyle, DEFAULT_STYLE } = await load('page-style.mjs');
  assert.deepEqual(normalizePageStyle(null).style, { ...DEFAULT_STYLE });
  assert.deepEqual(normalizePageStyle({}).style, { ...DEFAULT_STYLE });
  const ok = normalizePageStyle({ width: 'wide', color: '#AABBCC', paper: 'dots', publish: false, extra: 1,
    image: { id: IMG, url: 'https://res.cloudinary.com/x/a.png', opacity: 42.4, fit: 'tile', blur: 3 } });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.style, { width: 'wide', color: '#aabbcc', paper: 'dots', publish: false,
    image: { id: IMG, url: 'https://res.cloudinary.com/x/a.png', opacity: 42, fit: 'tile', blur: 3 } });
  for (const bad of [
    'x', [], { width: 'huge' }, { color: 'red' }, { color: '#abc' }, { color: '#gggggg' }, { paper: 'wavy' },
    { publish: 'yes' }, { image: { id: 'not-a-uuid' } }, { image: { id: IMG, opacity: 101 } }, { image: { id: IMG, opacity: -1 } },
    { image: { id: IMG, blur: 21 } }, { image: { id: IMG, opacity: '50' } }, { image: { id: IMG, fit: 'stretch' } },
  ]) assert.equal(normalizePageStyle(bad).ok, false, JSON.stringify(bad));
  // An unsafe URL is dropped (the server fills it in from the database).
  const unsafe = normalizePageStyle({ image: { id: IMG, url: 'https://x.com/a.png") ;}body{x:url("' } });
  assert.equal(unsafe.ok, true); assert.equal(unsafe.style.image.url, '');
  assert.equal(normalizePageStyle({ image: { id: IMG, url: 'javascript:alert(1)' } }).style.image.url, '');
  assert.equal(normalizePageStyle({ image: { id: IMG, url: 'http://x.com/a.png' } }).style.image.url, '');
});

test('text colour is picked for readable contrast (WCAG AA)', async () => {
  const { textColorFor, contrastRatio, DARK_TEXT, LIGHT_TEXT, PAGE_COLORS, pageTone } = await load('page-style.mjs');
  assert.equal(textColorFor('#ffffff'), DARK_TEXT);
  assert.equal(textColorFor('#000000'), LIGHT_TEXT);
  assert.equal(textColorFor('#0f172a'), LIGHT_TEXT);
  for (const c of [...PAGE_COLORS, '#ff0000', '#00ff00', '#0000ff', '#808080', '#ffcc00', '#7f00ff']) {
    assert.ok(contrastRatio(c, textColorFor(c)) >= 4.5, `${c} → ${textColorFor(c)}`);
  }
  assert.equal(pageTone({ color: '#1d1b26' }), 'dark');
  assert.equal(pageTone({ color: null }), 'light');
});

test('pageStyleCss: only safe values reach the stylesheet', async () => {
  const { pageStyleCss } = await load('page-style.mjs');
  const css = pageStyleCss({ color: '#0f172a', paper: 'grid', width: 'narrow',
    image: { id: IMG, url: 'https://res.cloudinary.com/demo/image/upload/v1/a.png', opacity: 30, fit: 'cover', blur: 2 } });
  assert.match(css, /\.wrap\{max-width:688px\}/);
  assert.match(css, /background-color:#0f172a/);
  assert.match(css, /url\("https:\/\/res\.cloudinary\.com\/demo\/image\/upload\/v1\/a\.png"\)/);
  assert.match(css, /opacity:0\.3/);
  assert.doesNotMatch(css, /<|javascript/);
  assert.equal(pageStyleCss({ color: 'red;}</style><script>' }), '', 'invalid style renders nothing');
  const sneaky = pageStyleCss({ image: { id: IMG, url: 'https://a.b/x");}*{color:red' } });
  assert.doesNotMatch(sneaky, /url\(/, 'unsafe url never reaches CSS');
  assert.match(pageStyleCss({ width: 'full' }), /max-width:none/);
});

test('built-in templates are valid and complete', async () => {
  const { NOTE_TEMPLATES, builtinTemplate } = await load('note-templates.mjs');
  const { normalizePageStyle } = await load('page-style.mjs');
  const keys = NOTE_TEMPLATES.map(t => t.key);
  assert.deepEqual(keys, ['blank', 'meeting', 'project', 'lesson', 'journal', 'weekly', 'checklist']);
  for (const t of NOTE_TEMPLATES) {
    assert.ok(t.name && t.description, t.key);
    assert.equal(normalizePageStyle(t.style).ok, true, t.key);
    assert.equal(typeof t.body, 'string');
  }
  assert.equal(builtinTemplate('meeting').name, 'Meeting notes');
  assert.equal(builtinTemplate('__proto__'), null);
});

test('splitSlides: top headings and --- split, code fences never do', async () => {
  const { splitSlides } = await load('slides.mjs');
  assert.deepEqual(splitSlides(''), ['']);
  assert.deepEqual(splitSlides('# A\none\n# B\ntwo'), ['# A\none', '# B\ntwo']);
  assert.deepEqual(splitSlides('Intro\n## A\n### sub\n## B'), ['Intro', '## A\n### sub', '## B']);
  assert.deepEqual(splitSlides('# A\n## a1\n## a2\n# B'), ['# A\n## a1\n## a2', '# B'], 'H2 under H1 stays on the slide');
  assert.deepEqual(splitSlides('one\n---\ntwo\n\n***\nthree'), ['one', 'two', 'three']);
  assert.deepEqual(splitSlides('# A\n```\n# not a heading\n---\n```\n# B'), ['# A\n```\n# not a heading\n---\n```', '# B']);
});

test('markdown images: https only, escaped, not mangled by emphasis', async () => {
  const { renderMarkdown, markdownExcerpt } = await load('markdown.mjs');
  const html = renderMarkdown('![a_b](https://res.cloudinary.com/x/c_fill_1/a_b.png)');
  assert.equal(html, '<p><img src="https://res.cloudinary.com/x/c_fill_1/a_b.png" alt="a_b" loading="lazy" referrerpolicy="no-referrer"></p>');
  assert.doesNotMatch(renderMarkdown('![x](javascript:alert(1))'), /<img/);
  assert.doesNotMatch(renderMarkdown('![x](http://insecure.example/a.png)'), /<img/);
  assert.doesNotMatch(renderMarkdown('![x](data:image/svg+xml,abc)'), /<img/);
  assert.doesNotMatch(renderMarkdown('![x](https://a.b/"onerror="alert(1))'), /onerror="/);
  assert.match(renderMarkdown('[link](https://a.b) ![i](https://a.b/i.png)'), /<a href="https:\/\/a\.b"[^>]*>link<\/a> <img/);
  assert.equal(markdownExcerpt('![drawing](https://x.y/z.png) Hello'), 'Hello');
});

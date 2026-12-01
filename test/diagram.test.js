'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { diagramEditorHTML } = require('../server/diagramTemplate');
test('diagram editor renders toolbar and valid inline JavaScript', () => {
  for (const watermark of [true, false]) {
    const html = diagramEditorHTML({ diagramId: 'test-diagram', watermark, watermarkText: 'example.test' });
    assert.match(html, /title="Undo \(Ctrl\+Z\)"><svg/);
    let scripts = 0;
    for (const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
      if (match[1].trim()) { new vm.Script(match[1]); scripts++; }
    }
    assert.equal(scripts, 1);
    assert.match(html, /id:DIAGRAM_ID\|\|'page-1'/);
  }
});
test('watermark text cannot inject HTML or terminate the inline script', () => {
  const hostile = '</script><script>alert(1)</script>';
  const html = diagramEditorHTML({ diagramId: 'test-diagram', watermark: true, watermarkText: hostile });
  assert.equal(html.includes(hostile), false);
  assert.match(html, /&lt;\/script&gt;/);
  assert.match(html, /\\u003c\/script>/);
});
test('bandwidth calculator terminates for camera → switch → recorder chains', () => {
  const html = diagramEditorHTML({ diagramId: 'test-diagram', watermark: false, watermarkText: 'x' });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  // Extract the self-contained calculator section (constants through calc()).
  const start = script.indexOf("const CF=");
  const end = script.indexOf('function spec(');
  assert.ok(start > 0 && end > start, 'calculator section not found');
  const node = (id, kind, icon) => ({ id, kind, icon, label: id });
  const context = vm.createContext({
    S: {
      nodes: [node('cam', 'CCTV', '📷'), node('sw', 'Network', '🔀'), node('nvr', 'Recording', '🗄️')],
      edges: [{ id: 'e1', s: 'cam', t: 'sw', bw: '' }, { id: 'e2', s: 'sw', t: 'nvr', bw: '' }],
    },
  });
  // Previously this looped forever (the camera was re-added to its own BFS path).
  const result = vm.runInContext(`${script.slice(start, end)}; calc()`, context, { timeout: 1000 });
  assert.equal(result.cnt.nvr, 1);
  assert.ok(result.em.e1.mbps > 0 && result.em.e2.mbps > 0);
});

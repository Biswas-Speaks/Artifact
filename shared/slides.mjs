/**
 * shared/slides.mjs
 * Split a notebook into presentation slides: at every `---` line and before
 * every heading of the top level used (H1 if there is one, otherwise H2).
 * Lines inside ``` code fences never split.
 */
export function splitSlides(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  let fenced = false;
  let top = 7;
  for (const line of lines) {
    if (/^```/.test(line)) fenced = !fenced;
    const h = !fenced && line.match(/^(#{1,2})\s/);
    if (h) top = Math.min(top, h[1].length);
  }
  const slides = [[]];
  fenced = false;
  for (const line of lines) {
    if (/^```/.test(line)) fenced = !fenced;
    if (!fenced && /^(-\s*){3,}$|^(\*\s*){3,}$|^(_\s*){3,}$/.test(line.trim())) { slides.push([]); continue; }
    const h = !fenced && line.match(/^(#{1,6})\s/);
    if (h && h[1].length === top && slides[slides.length - 1].some(l => l.trim())) slides.push([]);
    slides[slides.length - 1].push(line);
  }
  const out = slides.map(s => s.join('\n').trim()).filter(Boolean);
  return out.length ? out : [''];
}

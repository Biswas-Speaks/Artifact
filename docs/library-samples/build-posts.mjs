// Builds the 6 Library posts as JSON (same shape as docs/LIBRARY-PROMPT.md).
// Usage: node docs/library-samples/build-posts.mjs docs/library-samples/animations-and-guides.json
import fs from 'fs';
const DEMO = 'https://library-demos.biswa.io';
const fence = (lang, code) => '```' + lang + '\n' + code.trim() + '\n```';

const posts = [];

// ── 1. Guide: publish your first artifact ───────────────────────────────
posts.push({
  title: 'Publish your first artifact, step by step',
  slug: 'publish-your-first-artifact-step-by-step',
  category: 'guide',
  excerpt: 'Go from an empty project to a live site at your own biswa.io address in four steps: create, edit, preview and publish. The animated demo below walks through each one.',
  tags: ['getting-started', 'publishing', 'editor', 'beginner'],
  demo_url: `${DEMO}/publish.html`,
  html_content: `
This guide takes you from nothing to a live website at \`https://<name>.biswa.io\`. It takes about five minutes, and you do not need to install anything. Watch the **Live demo** at the bottom of this page to see each step animated.

## In short

1. **New artifact**: name your project.
2. **Edit**: write your page, styles and script.
3. **Preview**: check it in the live preview.
4. **Publish**: pick a subdomain and go live.

## 1. Create a new artifact

1. Sign in and open **My artifacts**.
2. Click **New artifact**.
3. Type a name, for example \`My first site\`. Only you see this name.
4. Click **Create & open editor**.

The editor opens on your new project.

## 2. Edit your page

The editor has three kinds of files:

- **Pages**, listed under **PAGES**. \`index.html\` is your home page. Click **Add page** (the + button) for more, such as \`about.html\`.
- **style.css**, one stylesheet shared by every page.
- **script.js**, one script shared by every page.

A page holds only what goes inside \`<body>\`. Biswa adds the \`<head>\` and links \`style.css\` and \`script.js\` for you. Try this in \`index.html\`:

${fence('html', `
<main class="hero">
  <h1>Hello, world</h1>
  <p>My first Biswa site.</p>
</main>
`)}

And this in \`style.css\`:

${fence('css', `
body { margin: 0; font-family: system-ui, sans-serif; background: #0f1220; color: #e9ecf5; }
.hero { min-height: 100vh; display: grid; place-content: center; text-align: center; }
`)}

The editor saves as you type. The status next to the title shows **Saving…**, then **Saved**.

## 3. Preview it

The **Live preview** pane updates while you type. Check it on a narrow window too, because many visitors use phones.

> The preview is private. Nobody else can see your page until you publish it.

## 4. Publish

1. Click **Publish** in the top bar.
2. Type a subdomain, for example \`my-first-site\`. Use lowercase letters, numbers and hyphens.
3. Wait for **Available** under the box. If it says **Not available**, try another name.
4. Click **Publish**.

Your site is now live at \`https://my-first-site.biswa.io\`. Open it in a new tab and share the link.

## Changing a live site

Your draft and your live site are separate copies. When you edit, the live site does not change until you click **Publish update**. This means you can try things safely. To throw away your edits, revert the draft to the live version. Older versions are kept in version history.

## Check before you share

- [ ] The page looks right on a phone-sized window.
- [ ] Every link and button works.
- [ ] No passwords, API keys or private details are in your files.

## Next steps

- [Keep API keys safe with the Secret Proxy](https://biswa.io/library/secret-proxy-step-by-step)
- [Add a typing text animation](https://biswa.io/library/typing-text-animation)
- [Connect Claude or ChatGPT](https://biswa.io/help/connect-ai) and let an assistant edit your site with you.
`,
});

// ── 2. Guide: Secret Proxy ───────────────────────────────────────────────
posts.push({
  title: 'Keep API keys safe with the Secret Proxy, step by step',
  slug: 'secret-proxy-step-by-step',
  category: 'guide',
  excerpt: 'Call a paid or private API from your published page without putting the key in your code. Save the key in Secrets, add a proxy, then call a short relative URL.',
  tags: ['secret-proxy', 'secrets', 'api', 'security'],
  demo_url: `${DEMO}/proxy.html`,
  html_content: `
Anything in your HTML, CSS or JavaScript can be read by every visitor. The Secret Proxy lets your page use an API key without the key ever reaching the browser. The **Live demo** below shows the request travelling step by step.

## In short

- Your page calls \`/__proxy/<name>/…\` with no key.
- Biswa adds your key on the server and forwards the request.
- The answer comes back to your page. The key stays on the server.

## What you need

- A published artifact (the proxy answers on published sites only).
- An API key, for example a free key from OpenWeather.

## 1. Save the key in Secrets

1. Open the **Secrets** page.
2. Click **Add secret**.
3. Name it \`OPENWEATHER_KEY\` and paste your key.

The key is stored encrypted. After you save it, nobody can read it back, including your own JavaScript.

## 2. Add a proxy to your project

1. Open your project in the editor.
2. Click the **Secrets** button (key icon) in the top bar, then **Add a proxy**.
3. Fill in:
   - **Name:** \`weather\`. Your page will call \`/__proxy/weather/…\`.
   - **API base URL:** \`https://api.openweathermap.org/data/2.5\`
   - **Secret:** \`OPENWEATHER_KEY\`
   - **Key goes in:** query parameter \`appid\`
4. Click **Create proxy**.

Many APIs want the key in a header instead, such as \`Authorization: Bearer …\`. Pick the header option for those.

## 3. Call it from script.js

Use a relative URL. There is no key anywhere in this code:

${fence('js', `
const ENV = { API: "/__proxy/weather", CITY: "Pune" };

async function showWeather() {
  const out = document.querySelector("#temp");
  try {
    const res = await fetch(\`\${ENV.API}/weather?q=\${ENV.CITY}&units=metric\`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    out.textContent = \`\${ENV.CITY}: \${Math.round(data.main.temp)} °C\`;
  } catch (err) {
    out.textContent = "Weather is unavailable right now.";
    console.error(err); // shows the reason in DevTools → Console
  }
}

showWeather();
`)}

Add a place for the result in \`index.html\`:

${fence('html', `<p id="temp">Loading the weather…</p>`)}

The script must run after this element exists. On Biswa it does, because \`script.js\` is added at the end of the page.

## 4. Publish and test

1. Click **Publish** (or **Publish update**).
2. Open \`https://<name>.biswa.io\`. The temperature appears.
3. Open DevTools → **Network**. You see \`/__proxy/weather/weather?q=Pune\` and no key.

The proxy does not answer in the editor preview. Publish first, or use the proxy's **Test** button.

## Good to know

- **Changing a key:** edit the secret on the Secrets page. Every proxy uses the new value at once, with no code changes.
- **Other websites:** only your own site can call your proxy, plus any https sites you list under **Other websites allowed to call it**.
- **Errors** come back as JSON with an \`error\` and a \`code\`, for example \`NO_SECRET\` when the secret was deleted.

## Next steps

- [Publish your first artifact](https://biswa.io/library/publish-your-first-artifact-step-by-step)
- [Read the developer docs](https://biswa.io/developers)
- Show the weather with an [animated loading screen](https://biswa.io/library/animated-loading-screen) while it loads.
`,
});

// ── 3. Tutorial: typing text ─────────────────────────────────────────────
posts.push({
  title: 'Add a typing text animation to your page',
  slug: 'typing-text-animation',
  category: 'tutorial',
  excerpt: 'Make a headline that types a word, pauses, erases it and types the next one. Uses about 15 lines of JavaScript, a blinking caret in CSS and no libraries.',
  tags: ['animation', 'javascript', 'css', 'hero'],
  demo_url: `${DEMO}/typing.html`,
  html_content: `
A typing headline tells visitors several things about you in one line: "I build websites… dashboards… small tools". This tutorial builds it with plain HTML, CSS and JavaScript. See the finished result in the **Live demo** below.

## What you'll build

- A headline whose last word types itself, letter by letter.
- A pause, then the word erases and the next one types.
- A blinking caret, and a still version for visitors who turn off motion.

## 1. Add the HTML

Paste this into \`index.html\`. The word types into the empty \`<span>\`:

${fence('html', `
<main class="hero">
  <h1 class="type-line">I build <span id="typed"></span><span class="caret" aria-hidden="true">|</span></h1>
  <p>Hi, I'm Asha. Pick any project and I'll help you ship it.</p>
</main>
`)}

## 2. Add the CSS

Paste this into \`style.css\`. The caret blinks with a keyframe animation:

${fence('css', `
body { margin: 0; font-family: system-ui, sans-serif; background: #0f1220; color: #e9ecf5; }
.hero { min-height: 100vh; display: grid; place-content: center; padding: 24px; }
.type-line { font-size: clamp(1.8rem, 6vw, 3rem); margin: 0 0 12px; }
#typed, .caret { color: #6c8cff; }
.caret { animation: blink 1s step-end infinite; }
@keyframes blink { 50% { opacity: 0; } }

@media (prefers-reduced-motion: reduce) {
  .caret { animation: none; }
}
`)}

## 3. Add the JavaScript

Paste this into \`script.js\`. Change the words and speeds in \`ENV\`:

${fence('js', `
const ENV = {
  WORDS: ["websites", "dashboards", "small tools", "portfolios"],
  TYPE_MS: 90,    // time per letter while typing
  ERASE_MS: 45,   // time per letter while erasing
  HOLD_MS: 1400   // pause on a full word
};

const target = document.getElementById("typed");
let word = 0, chars = 0, erasing = false;

function tick() {
  const text = ENV.WORDS[word];
  chars += erasing ? -1 : 1;
  target.textContent = text.slice(0, chars);

  let wait = erasing ? ENV.ERASE_MS : ENV.TYPE_MS;
  if (!erasing && chars === text.length) { erasing = true; wait = ENV.HOLD_MS; }
  else if (erasing && chars === 0) { erasing = false; word = (word + 1) % ENV.WORDS.length; wait = 300; }
  setTimeout(tick, wait);
}

if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  target.textContent = ENV.WORDS[0];
} else {
  tick();
}
`)}

## How it works

- \`chars\` counts how many letters of the current word are showing.
- Each \`tick\` adds or removes one letter, then schedules the next tick.
- At a full word it switches to erasing after \`HOLD_MS\`. At an empty word it moves to the next one.
- Visitors who ask their device for less motion see the first word, still.

## 4. Preview and publish

- [ ] The word types, pauses, erases and changes.
- [ ] The caret blinks next to the word.
- [ ] Your own words are in \`ENV.WORDS\`.

Click **Publish** when you're happy, or **Publish update** if the site is already live.

## Next steps

- [Reveal sections as visitors scroll](https://biswa.io/library/reveal-on-scroll-animation)
- [Animated number counters](https://biswa.io/library/animated-number-counters)
- [Publish your first artifact](https://biswa.io/library/publish-your-first-artifact-step-by-step)
`,
});

// ── 4. Tutorial: reveal on scroll ────────────────────────────────────────
posts.push({
  title: 'Reveal sections as visitors scroll',
  slug: 'reveal-on-scroll-animation',
  category: 'tutorial',
  excerpt: 'Fade and slide blocks into view the first time they scroll onto the screen. Uses IntersectionObserver, two CSS rules and one class you can add to any block.',
  tags: ['animation', 'scroll', 'intersection-observer', 'css'],
  demo_url: `${DEMO}/reveal.html`,
  html_content: `
A gentle fade-in as each section appears makes a long page feel alive. This tutorial uses \`IntersectionObserver\`, which tells you when an element enters the screen without listening to every scroll. Scroll inside the **Live demo** below to try it.

## What you'll build

- Blocks that start slightly lower and invisible.
- When a block comes into view, it fades and slides up once.
- An optional small delay so blocks in a row appear one after another.

## 1. Add the HTML

Give every block you want to animate the class \`reveal\`. Paste this into \`index.html\`:

${fence('html', `
<main class="page">
  <h1>Why work with me</h1>
  <p>Scroll down.</p>
  <div class="spacer"></div>

  <div class="card reveal"><h2>Fast</h2><p>Most sites go live within a week.</p></div>
  <div class="card reveal" style="--delay: .1s"><h2>Clear</h2><p>You see progress every day.</p></div>
  <div class="card reveal" style="--delay: .2s"><h2>Kind</h2><p>Plain English, no jargon.</p></div>
</main>
`)}

## 2. Add the CSS

Paste this into \`style.css\`. The hidden state and the visible state are two rules:

${fence('css', `
body { margin: 0; font-family: system-ui, sans-serif; background: #0f1220; color: #e9ecf5; }
.page { max-width: 720px; margin: 0 auto; padding: 24px; }
.spacer { height: 80vh; }
.card { margin-bottom: 16px; padding: 18px; border-radius: 14px; background: #181c2e; }

.reveal {
  opacity: 0;
  transform: translateY(32px);
  transition: opacity .6s ease, transform .6s ease;
  transition-delay: var(--delay, 0s);
}
.reveal.is-visible { opacity: 1; transform: none; }

@media (prefers-reduced-motion: reduce) {
  .reveal { opacity: 1; transform: none; transition: none; }
}
`)}

## 3. Add the JavaScript

Paste this into \`script.js\`:

${fence('js', `
const observer = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target); // animate once, then stop watching
    }
  });
}, { threshold: 0.15 });

document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
`)}

## How it works

- The observer calls you when at least 15% of a block (\`threshold: 0.15\`) is on screen.
- Adding \`is-visible\` switches the CSS to the visible state, and the \`transition\` animates the change.
- \`unobserve\` stops watching, so each block animates only once.
- \`--delay\` on a block staggers it behind its neighbours.

## 4. Preview and publish

- [ ] Blocks are hidden until you scroll to them.
- [ ] Each block fades and slides up once.
- [ ] With "reduce motion" turned on in your device settings, everything shows at once.

Then click **Publish** or **Publish update**.

## Next steps

- [Animated number counters](https://biswa.io/library/animated-number-counters) use the same observer.
- [Add a typing text animation](https://biswa.io/library/typing-text-animation)
- [Build an animated loading screen](https://biswa.io/library/animated-loading-screen)
`,
});

// ── 5. Tutorial: counters ────────────────────────────────────────────────
posts.push({
  title: 'Animated number counters for your stats',
  slug: 'animated-number-counters',
  category: 'tutorial',
  excerpt: 'Make numbers like 1,250+ visitors count up from zero when they scroll into view. Set each number in HTML with a data attribute; the script does the rest.',
  tags: ['animation', 'javascript', 'stats', 'landing-page'],
  demo_url: `${DEMO}/counters.html`,
  html_content: `
Numbers that count up catch the eye and make your results feel real. This tutorial animates any number on your page from zero to its value, the first time it comes into view. Watch it in the **Live demo** below.

## What you'll build

- Stat cards such as **1,250+ Happy visitors**.
- Each number counts up quickly, then slows down at the end.
- Numbers use Indian digit grouping (1,25,000) and an optional suffix like \`+\` or \`%\`.

## 1. Add the HTML

Each number goes in \`data-target\`. The visible text starts at 0. Paste this into \`index.html\`:

${fence('html', `
<main class="page">
  <h1>Our year in numbers</h1>
  <div class="stats">
    <div class="stat"><span class="count" data-target="1250" data-suffix="+">0</span><p>Happy visitors</p></div>
    <div class="stat"><span class="count" data-target="48">0</span><p>Projects shipped</p></div>
    <div class="stat"><span class="count" data-target="99" data-suffix="%">0</span><p>On-time delivery</p></div>
  </div>
</main>
`)}

## 2. Add the CSS

Paste this into \`style.css\`. \`tabular-nums\` keeps every digit the same width, so the number does not wobble while it counts:

${fence('css', `
body { margin: 0; font-family: system-ui, sans-serif; background: #0f1220; color: #e9ecf5; }
.page { max-width: 860px; margin: 0 auto; padding: 24px; }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; }
.stat { padding: 18px; border-radius: 14px; background: #181c2e; text-align: center; }
.count { display: block; font-size: 2.4rem; font-weight: 700; color: #6c8cff; font-variant-numeric: tabular-nums; }
.stat p { margin: 4px 0 0; color: #9aa3bd; }
`)}

## 3. Add the JavaScript

Paste this into \`script.js\`. Change the speed in \`ENV\`:

${fence('js', `
const ENV = { DURATION_MS: 1600 };
const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function animateCount(el) {
  const target = Number(el.dataset.target);
  const suffix = el.dataset.suffix || "";
  if (REDUCED) { el.textContent = target.toLocaleString("en-IN") + suffix; return; }

  const start = performance.now();
  function frame(now) {
    const progress = Math.min((now - start) / ENV.DURATION_MS, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // fast start, gentle finish
    el.textContent = Math.round(target * eased).toLocaleString("en-IN") + suffix;
    if (progress < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

const observer = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      animateCount(entry.target);
      observer.unobserve(entry.target);
    }
  });
}, { threshold: 0.5 });

document.querySelectorAll(".count").forEach((el) => observer.observe(el));
`)}

## How it works

- \`requestAnimationFrame\` runs once per screen refresh, so the count is smooth.
- \`progress\` goes from 0 to 1 over \`DURATION_MS\`. The ease-out curve makes it slow down near the end.
- \`toLocaleString("en-IN")\` adds the commas. Use \`"en-US"\` for 125,000 style grouping.
- The observer starts each counter when half of it is on screen, and only once.

## 4. Preview and publish

- [ ] Each number counts from 0 to its value.
- [ ] The suffix (\`+\`, \`%\`) appears.
- [ ] Your real numbers are in \`data-target\`.

Click **Publish** or **Publish update**.

## Next steps

- [Reveal sections as visitors scroll](https://biswa.io/library/reveal-on-scroll-animation)
- [Build an animated loading screen](https://biswa.io/library/animated-loading-screen)
- [Publish your first artifact](https://biswa.io/library/publish-your-first-artifact-step-by-step)
`,
});

// ── 6. Tutorial: loading screen ──────────────────────────────────────────
posts.push({
  title: 'Build an animated loading screen',
  slug: 'animated-loading-screen',
  category: 'tutorial',
  excerpt: 'Show a spinner and a progress bar while your page loads, then fade it out and fade your content in. Waits for the page to load and for a minimum time.',
  tags: ['animation', 'loading', 'css', 'javascript'],
  demo_url: `${DEMO}/loader.html`,
  html_content: `
A short loading screen hides a half-drawn page and gives your site a polished first impression. This one waits until the page has fully loaded, and stays up for a minimum time so it never just flashes. Press **Replay** in the **Live demo** below to see it again.

## What you'll build

- A full-screen cover with a spinning ring and a progress bar.
- It fades out when the page has loaded **and** at least 2 seconds have passed.
- Your content then fades in.

## 1. Add the HTML

Paste this into \`index.html\`. The loader comes first; your content starts hidden:

${fence('html', `
<div id="loader" class="loader" role="status" aria-label="Loading">
  <div class="spinner"></div>
  <div class="bar"><span id="bar-fill"></span></div>
  <p id="percent">0%</p>
</div>

<main id="content" class="page" hidden>
  <h1>Welcome in</h1>
  <p>Your page content goes here.</p>
</main>
`)}

## 2. Add the CSS

Paste this into \`style.css\`. The spinner is one rotating border; the bar is a strip whose width the script sets:

${fence('css', `
body { margin: 0; font-family: system-ui, sans-serif; background: #0f1220; color: #e9ecf5; }
.page { max-width: 720px; margin: 0 auto; padding: 24px; }

.loader {
  position: fixed; inset: 0; z-index: 10;
  display: grid; place-content: center; justify-items: center; gap: 16px;
  background: #0f1220;
  transition: opacity .5s ease, visibility .5s ease;
}
.loader.done { opacity: 0; visibility: hidden; }

.spinner {
  width: 46px; height: 46px; border-radius: 50%;
  border: 4px solid #ffffff1f; border-top-color: #6c8cff;
  animation: spin .8s linear infinite;
}
.bar { width: 220px; height: 6px; border-radius: 999px; background: #ffffff1a; overflow: hidden; }
.bar span { display: block; height: 100%; width: 0; background: linear-gradient(90deg, #6c8cff, #35d0a5); }
#percent { margin: 0; color: #9aa3bd; font-family: ui-monospace, monospace; }

.fade-in { animation: fadeUp .6s ease both; }
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes fadeUp { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }

@media (prefers-reduced-motion: reduce) {
  .spinner, .fade-in { animation: none; }
}
`)}

## 3. Add the JavaScript

Paste this into \`script.js\`. Set the minimum time in \`ENV\`:

${fence('js', `
const ENV = { MIN_MS: 2000 };
const loader = document.getElementById("loader");
const fill = document.getElementById("bar-fill");
const percent = document.getElementById("percent");
const content = document.getElementById("content");

const start = performance.now();
let done = false;

function frame(now) {
  if (done) return;
  const progress = Math.min((now - start) / ENV.MIN_MS, 1);
  fill.style.width = Math.round(progress * 100) + "%";
  percent.textContent = Math.round(progress * 100) + "%";
  if (progress < 1) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const pageLoaded = new Promise((resolve) => {
  if (document.readyState === "complete") resolve();
  else window.addEventListener("load", resolve, { once: true });
});
const minTime = new Promise((resolve) => setTimeout(resolve, ENV.MIN_MS));

Promise.all([pageLoaded, minTime]).then(() => {
  done = true;
  fill.style.width = "100%";
  percent.textContent = "100%";
  loader.classList.add("done");
  content.hidden = false;
  content.classList.add("fade-in");
});
`)}

## How it works

- \`pageLoaded\` finishes when images, styles and scripts have loaded.
- \`minTime\` finishes after \`MIN_MS\`. \`Promise.all\` waits for both, so the loader never flashes by.
- The bar shows the time passed. It is a friendly estimate, not a real download meter.
- \`visibility: hidden\` after the fade means the cover no longer blocks clicks.

## 4. Preview and publish

- [ ] The spinner turns and the bar fills.
- [ ] The cover fades out and the content fades in.
- [ ] Keep \`MIN_MS\` short (1 to 2 seconds). Visitors don't like waiting.

Click **Publish** or **Publish update**.

## Next steps

- [Add a typing text animation](https://biswa.io/library/typing-text-animation) to the content that appears.
- [Keep API keys safe with the Secret Proxy](https://biswa.io/library/secret-proxy-step-by-step) and load live data behind the loader.
- [Reveal sections as visitors scroll](https://biswa.io/library/reveal-on-scroll-animation)
`,
});

const out = posts.map(p => ({
  title: p.title, slug: p.slug, category: p.category, excerpt: p.excerpt, tags: p.tags,
  content_format: 'markdown', html_content: p.html_content.trim(), banner_url: null, demo_url: p.demo_url, published: false,
}));
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2) + '\n');
console.log(out.length, 'posts');

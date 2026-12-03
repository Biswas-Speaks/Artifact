// Library demos: one shared script; each page has <main data-demo="..."> and runs its own part.
const ENV = Object.freeze({
  STEP_MS: 3200,              // publish walkthrough: time per step
  WORDS: ["websites", "dashboards", "small tools", "portfolios"],
  TYPE_MS: 90, ERASE_MS: 45, HOLD_MS: 1400,
  COUNT_MS: 1600,             // counters: animation length
  LOADER_MIN_MS: 2000         // loading screen: shortest time it stays up
});

// Inside the Library's demo frame: use the compact layout (see .embedded in style.css).
if (window.self !== window.top) document.documentElement.classList.add("embedded");

const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const demo = $("[data-demo]")?.dataset.demo;

// ── Publish walkthrough: steps advance on a timer; Back / Next / Pause ──
function publishDemo() {
  const scenes = $$(".scene"), steps = $$(".stepper li"), caption = $("#caption"), pause = $("#pause");
  let current = 0, timer = null;
  function show(i) {
    current = (i + scenes.length) % scenes.length;
    scenes.forEach((s, n) => s.classList.toggle("active", n === current));
    steps.forEach((s, n) => { s.classList.toggle("done", n < current); s.classList.toggle("now", n === current); });
    caption.innerHTML = scenes[current].dataset.caption;
  }
  function play() { clearInterval(timer); timer = setInterval(() => show(current + 1), ENV.STEP_MS); pause.textContent = "Pause"; pause.setAttribute("aria-pressed", "false"); }
  function stop() { clearInterval(timer); timer = null; pause.textContent = "Play"; pause.setAttribute("aria-pressed", "true"); }
  $("#prev").addEventListener("click", () => { show(current - 1); if (timer) play(); });
  $("#next").addEventListener("click", () => { show(current + 1); if (timer) play(); });
  pause.addEventListener("click", () => (timer ? stop() : play()));
  show(0);
  if (REDUCED) stop(); else play();
}

// ── Secret Proxy: a request travels page → proxy (adds key) → API → back ──
function proxyDemo() {
  const packet = $("#packet"), nodes = $$(".node"), caption = $("#caption");
  const STAGES = [
    { at: "16%", lit: 0, label: "GET /__proxy/weather/…", reply: false,
      text: "1. Your page calls <code>fetch(\"/__proxy/weather/weather?q=Pune\")</code>. There is no key in the request." },
    { at: "50%", lit: 1, label: "+ appid=••••••", reply: false,
      text: "2. The Secret Proxy on biswa.io adds your key from <b>Secrets</b>. It is decrypted only on the server." },
    { at: "84%", lit: 2, label: "+ appid=••••••", reply: false,
      text: "3. The API checks the key and answers, as if your own server had called it." },
    { at: "50%", lit: 1, label: "200 · 31 °C", reply: true,
      text: "4. The answer comes back through the proxy. The key stays on the server." },
    { at: "16%", lit: 0, label: "200 · 31 °C", reply: true,
      text: "5. Your page shows the data. Visitors can open DevTools and still never see the key." }
  ];
  let i = 0;
  function show() {
    const s = STAGES[i];
    packet.style.left = s.at;
    packet.textContent = s.label;
    packet.classList.toggle("reply", s.reply);
    nodes.forEach((n, k) => n.classList.toggle("lit", k === s.lit));
    caption.innerHTML = s.text;
    i = (i + 1) % STAGES.length;
  }
  show();
  if (!REDUCED) setInterval(show, 2400);
  else $("#replay").hidden = false;
  $("#replay").addEventListener("click", show);
}

// ── Typing: type a word, pause, erase it, go to the next one ──
function typingDemo() {
  const target = $("#typed");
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
  if (REDUCED) target.textContent = ENV.WORDS[0]; else tick();
}

// ── Scroll reveal: add .is-visible when a block scrolls into view ──
function revealDemo() {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) { entry.target.classList.add("is-visible"); observer.unobserve(entry.target); }
    });
  }, { threshold: 0.15 });
  $$(".reveal").forEach((el) => observer.observe(el));
}

// ── Counters: count up from 0 with an ease-out curve when visible ──
function countersDemo() {
  function animateCount(el) {
    const target = Number(el.dataset.target), suffix = el.dataset.suffix || "";
    if (REDUCED) { el.textContent = target.toLocaleString("en-IN") + suffix; return; }
    const start = performance.now();
    function frame(now) {
      const progress = Math.min((now - start) / ENV.COUNT_MS, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(target * eased).toLocaleString("en-IN") + suffix;
      if (progress < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) { animateCount(entry.target); observer.unobserve(entry.target); }
    });
  }, { threshold: 0.5 });
  $$(".count").forEach((el) => observer.observe(el));
  $("#replay").addEventListener("click", () => $$(".count").forEach(animateCount));
}

// ── Loading screen: stays until the page has loaded AND a minimum time passed ──
function loaderDemo() {
  const loader = $("#loader"), fill = $("#bar-fill"), percent = $("#percent"), content = $("#content");
  const start = performance.now();
  const loaded = new Promise((resolve) => (document.readyState === "complete" ? resolve() : window.addEventListener("load", resolve, { once: true })));
  let done = false;
  function frame(now) {
    if (done) return;
    const progress = Math.min((now - start) / ENV.LOADER_MIN_MS, 1);
    fill.style.width = Math.round(progress * 100) + "%";
    percent.textContent = Math.round(progress * 100) + "%";
    if (progress < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  const minTime = new Promise((resolve) => setTimeout(resolve, REDUCED ? 0 : ENV.LOADER_MIN_MS));
  Promise.all([loaded, minTime]).then(() => {
    done = true;
    fill.style.width = "100%";
    percent.textContent = "100%";
    loader.classList.add("done");
    content.hidden = false;
    content.classList.add("fade-in");
  });
  $("#replay").addEventListener("click", () => window.location.reload());
}

// ── Ideas: tabs + problem → solution cards that play while on screen ──
function ideasDemo() {
  const tabs = $$(".tab"), PROBLEM_MS = 3600, SOLUTION_MS = 5200, PAUSE_MS = 12000;
  function selectTab(tab, focus) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute("aria-controls"));
      panel.hidden = !on;
      if (on) $$(".sc", panel).forEach((c, i) => c.reset(i));
    });
    if (focus) tab.focus();
    history.replaceState(null, "", "#" + tab.id.replace("tab-", ""));
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => selectTab(tab, false));
    tab.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) { e.preventDefault(); selectTab(tabs[(i + step + tabs.length) % tabs.length], true); }
    });
  });

  const cards = $$(".sc");
  const seen = new IntersectionObserver((entries) => entries.forEach((e) => { e.target.visible = e.isIntersecting; }), { threshold: 0.4 });
  cards.forEach((card) => {
    const stage = $(".stage", card), button = $(".flip", card);
    card.show = (solution, sweep) => {
      card.solution = solution;
      stage.classList.toggle("is-sol", solution);
      button.textContent = solution ? "Show problem" : "Show solution";
      if (sweep) { stage.classList.toggle("sweep", false); void stage.offsetWidth; stage.classList.toggle("sweep", true); }
    };
    card.reset = (i) => { card.show(false, false); card.next = performance.now() + PROBLEM_MS + i * 350; };
    button.addEventListener("click", () => { card.show(!card.solution, true); card.next = performance.now() + PAUSE_MS; });
    card.reset(0);
    seen.observe(card);
  });
  if (!REDUCED) {
    setInterval(() => {
      const now = performance.now();
      cards.forEach((card) => {
        if (!card.visible || card.closest("[hidden]") || now < card.next) return;
        card.show(!card.solution, true);
        card.next = now + (card.solution ? SOLUTION_MS : PROBLEM_MS);
      });
    }, 250);
  }
  const start = tabs.find((t) => "#" + t.id.replace("tab-", "") === location.hash) || tabs[0];
  selectTab(start, false);
}

const DEMOS = { publish: publishDemo, proxy: proxyDemo, typing: typingDemo, reveal: revealDemo, counters: countersDemo, loader: loaderDemo, ideas: ideasDemo };
if (DEMOS[demo]) DEMOS[demo]();

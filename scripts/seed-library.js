#!/usr/bin/env node
'use strict';

/**
 * Seed example Library (knowledge base) posts and the live "Sheet form" demo
 * artifact. Idempotent: existing posts (by slug) and a taken subdomain are left
 * untouched. Uses DATABASE_URL / BASE_DOMAIN / PUBLIC_PROTO / PUBLIC_PORT.
 *
 *   node scripts/seed-library.js --owner <admin-username> [--draft]
 *
 * --owner  account that authors the posts and owns the demo artifact
 * --draft  insert posts unpublished so an admin can review them first
 */

require('dotenv').config();
const crypto = require('crypto');
const { Client } = require('pg');

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const OWNER = arg('owner');
const PUBLISH = !process.argv.includes('--draft');
const BASE = (process.env.BASE_DOMAIN || 'biswa.io').toLowerCase();
const PROTO = process.env.PUBLIC_PROTO || 'https';
const PORT = process.env.PUBLIC_PORT ? `:${process.env.PUBLIC_PORT}` : '';
const DEMO_SUB = 'sheet-form';
const DEMO_URL = `${PROTO}://${DEMO_SUB}.${BASE}${PORT}`;
const SITE = (process.env.SITE_URL || `${PROTO}://${BASE}${PORT}`).replace(/\/$/, '');

// ── Demo artifact: a form that posts to a Google Apps Script web app ────────
const DEMO = {
  name: 'Sheet form (demo)',
  pages: [{ n: 'index.html', h: `<main class="card">
  <p class="eyebrow">Live demo</p>
  <h1>Send us a message</h1>
  <p class="lead">Responses go straight into a Google Sheet — no server needed.</p>
  <form id="form" novalidate>
    <label>Name<input name="name" required maxlength="80" autocomplete="name"></label>
    <label>Email<input name="email" type="email" required maxlength="120" autocomplete="email"></label>
    <label>Message<textarea name="message" required maxlength="1000" rows="4"></textarea></label>
    <!-- Honeypot: real people never see or fill this field -->
    <label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
    <button id="send" type="submit">Send</button>
    <p id="status" role="status" aria-live="polite"></p>
  </form>
  <p class="note" id="mode"></p>
</main>` }],
  css: `*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:linear-gradient(135deg,#eef2ff,#fdf2f8);color:#0f172a;padding:24px}
.card{width:min(460px,100%);background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:28px;box-shadow:0 20px 50px -20px rgba(15,23,42,.25)}
.eyebrow{margin:0;font:600 11px/1 ui-monospace,monospace;letter-spacing:.2em;text-transform:uppercase;color:#6366f1}
h1{margin:8px 0 4px;font-size:26px}.lead{margin:0 0 18px;color:#475569}
label{display:block;font-size:13px;font-weight:600;margin-bottom:12px}
input,textarea{display:block;width:100%;margin-top:6px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font:inherit}
input:focus,textarea:focus{outline:2px solid #6366f1;outline-offset:1px;border-color:transparent}
button{width:100%;padding:12px;border:0;border-radius:10px;background:#0f172a;color:#fff;font:600 15px system-ui;cursor:pointer}
button:disabled{opacity:.6;cursor:wait}.hp{position:absolute;left:-9999px}
#status{min-height:1.5em;margin:12px 0 0;font-size:14px}.ok{color:#15803d}.err{color:#b91c1c}
.note{margin:16px 0 0;font-size:12px;color:#64748b}`,
  js: `// Paste your Apps Script web app URL here (Deploy → Manage deployments → Web app URL).
const SCRIPT_URL = '';

const form = document.getElementById('form');
const status = document.getElementById('status');
const send = document.getElementById('send');
document.getElementById('mode').textContent = SCRIPT_URL
  ? 'Connected to a Google Sheet.'
  : 'Demo mode: set SCRIPT_URL in script.js to save responses to your Sheet.';

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (data.website) return;                       // honeypot filled → silently ignore bots
  delete data.website;
  if (!form.checkValidity()) { status.className = 'err'; status.textContent = 'Please fill in every field with a valid email.'; return; }
  send.disabled = true; status.className = ''; status.textContent = 'Sending…';
  try {
    if (SCRIPT_URL) {
      // text/plain avoids a CORS preflight; Apps Script reads e.postData.contents.
      await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
    } else {
      await new Promise(r => setTimeout(r, 500));
    }
    status.className = 'ok';
    status.textContent = SCRIPT_URL ? 'Thanks! Saved to the sheet.' : 'Demo mode: this would be saved as ' + JSON.stringify(data);
    form.reset();
  } catch {
    status.className = 'err'; status.textContent = 'Could not send. Check your connection and try again.';
  } finally { send.disabled = false; }
});`,
};

// ── Library posts (Markdown) ─────────────────────────────────────────────────
const POSTS = [
  {
    slug: 'google-sheets-form-backend', category: 'tutorial', tags: ['google-sheets', 'forms', 'apps-script', 'no-backend'],
    title: 'Save form responses to Google Sheets (no backend)',
    excerpt: 'Build a contact form on Biswa that writes every submission into a Google Sheet using a 10-line Apps Script — free, no server, live in 15 minutes.',
    demo: true,
    body: `Want a working form without running a server? Google Sheets can be your database and **Apps Script** your tiny API. This guide builds a contact form that saves every response as a new row.

> Try the finished form below this article, then build your own copy.

## What you'll build

- A Google Sheet that stores responses (date, name, email, message).
- A 10-line Apps Script deployed as a web app — your free "backend".
- A Biswa artifact with the form, published on its own subdomain.

## 1. Create the sheet

1. Create a new Google Sheet and rename the first tab to \`Responses\`.
2. In row 1 add the headers: \`Date\`, \`Name\`, \`Email\`, \`Message\`.

## 2. Add the Apps Script

In the sheet open **Extensions → Apps Script**, replace the code with:

\`\`\`js
function doPost(e) {
  const sheet = SpreadsheetApp.getActive().getSheetByName('Responses');
  const d = JSON.parse(e.postData.contents);
  sheet.appendRow([new Date(), d.name, d.email, d.message]);
  return ContentService.createTextOutput(JSON.stringify({ ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}
\`\`\`

## 3. Deploy it as a web app

1. Click **Deploy → New deployment → Web app**.
2. Set **Execute as: Me** and **Who has access: Anyone**.
3. Authorize the script when asked, then copy the **Web app URL** (it ends in \`/exec\`).

Every time you change the script, use **Deploy → Manage deployments → Edit → New version**, otherwise the URL keeps running the old code.

## 4. Build the form in Biswa

1. In the Studio click **New artifact**.
2. Put the form in \`index.html\` — name, email, message and a hidden honeypot field.
3. In \`script.js\` set \`SCRIPT_URL\` to your web app URL and send the form as JSON:

\`\`\`js
form.onsubmit = async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (data.website) return; // honeypot: bots fill hidden fields
  await fetch(SCRIPT_URL, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids a CORS preflight
  });
  status.textContent = 'Thanks! Saved to the sheet.';
};
\`\`\`

4. **Publish** it to a subdomain such as \`my-form\`. Published artifacts can call your Apps Script URL directly.

The complete demo code (HTML, CSS and JavaScript) is in the live demo below — open it and view the page source to copy it.

## Why the form lives in an artifact

Library posts are shown inside a locked-down sandbox, so interactive forms belong in a published artifact. Link to it from your post, or embed it — like the demo below.

## Security tips

- **The Apps Script URL is public.** Never put secrets, API keys or passwords in the form or its script.
- Add a hidden **honeypot** field (\`website\`) and ignore submissions that fill it — most spam bots do.
- Validate on the script side too: check lengths and that the email contains \`@\` before \`appendRow\`.
- Use a separate sheet for public forms; share it only with people who need the responses.
- If spam gets through, add a simple question ("What is 3 + 4?") and check it in \`doPost\`.

## Next steps

- Send yourself an email on each response with \`MailApp.sendEmail\`.
- Show a live response counter by reading the sheet with a \`doGet\` function.
- See [12 things to build with a Google Sheet backend](/library/google-sheets-backend-ideas).`,
  },
  {
    slug: 'google-sheets-backend-ideas', category: 'ideas', tags: ['google-sheets', 'apps-script', 'ideas'],
    title: '12 things to build with a Google Sheet backend',
    excerpt: 'Polls, RSVPs, quizzes, booking forms, inventories and live dashboards — the same Sheet + Apps Script pattern powers all of them.',
    body: `The [Sheets form tutorial](/library/google-sheets-form-backend) pattern — an artifact that posts JSON to an Apps Script web app — goes much further than contact forms.

## Collect

1. **Contact and feedback forms** — the classic. Add a rating field for feedback.
2. **Event RSVPs** — name, number of guests, dietary needs; count seats with a formula.
3. **Newsletter signups** — store emails, then export the column to your mail tool.
4. **Attendance check-in** — one tap per person at the door, timestamped automatically.
5. **Order and booking forms** — product, quantity and preferred date; mark rows as done.

## Engage

6. **Polls and voting** — one row per vote; a pivot table shows the results.
7. **Quizzes with a score sheet** — score answers in the script and return the result.
8. **Suggestion boxes** — anonymous ideas with an upvote counter.

## Track

9. **A mini inventory tracker** — add, remove and count items from a phone.
10. **Habit or workout logs** — a quick daily form, charts in the sheet.
11. **Bug reports** — page, steps and severity, sorted by a filter view.

## Show

12. **Live dashboards** — publish the sheet as CSV (**File → Share → Publish to web**) and draw charts in an artifact with \`fetch\` and a canvas or SVG.

## Good habits for every idea

- Keep secrets out of the form: the script URL is public.
- Add a honeypot field and validate inputs in \`doPost\`.
- Give each project its own sheet and deployment.`,
  },
  {
    slug: 'connect-claude-and-chatgpt', category: 'integration', tags: ['claude', 'chatgpt', 'mcp', 'ai'],
    title: 'Connect Claude or ChatGPT to your studio',
    excerpt: 'Paste one URL and let an AI assistant create and update your artifacts, notebooks and diagrams — only with the permissions you choose.',
    body: `Biswa runs an **MCP server**, the standard way AI assistants use outside tools. Once connected, you can ask things like *"Create a notebook with today's meeting notes"* or *"Draw a diagram of my home network"*.

## Find your connection URL

Open **Settings → Connect Claude & ChatGPT** and copy the MCP server URL (it ends in \`/mcp\`).

## Claude (web and desktop)

1. Open **Settings → Connectors → Add custom connector**.
2. Name it "Biswa Artifacts" and paste the URL.
3. Click **Connect**, sign in to Biswa and choose the permissions.

## Claude Code

\`\`\`bash
claude mcp add --transport http biswa ${SITE}/mcp
\`\`\`

Then run \`/mcp\` and choose **Authenticate**.

## ChatGPT

In **Settings → Apps & Connectors → Advanced** turn on **Developer mode**, choose **Create**, paste the URL and pick **OAuth**. (Availability depends on your ChatGPT plan.)

## Other apps: sign in with a link

Apps that run tools locally (Claude Desktop, Cursor, …) can use the bundled connector. When it needs you, it shows a **sign-in link and code** — open it, approve, and it connects by itself. Nothing to copy.

## You stay in control

- Assistants only see **your own** studio — never other people's data, passwords, secrets or billing.
- Publishing is a separate permission and is **off by default**.
- See and disconnect every connected app in Settings at any time.

Developers: the full reference is on the [developer page](/developers).`,
  },
  {
    slug: 'publish-your-first-artifact', category: 'guide', tags: ['getting-started', 'artifacts', 'publishing'],
    title: 'Publish your first artifact in 5 minutes',
    excerpt: 'From a blank page to a live site on its own subdomain: create, edit, preview and publish.',
    body: `An **artifact** is a small website — one or more HTML pages with CSS and JavaScript — that you can publish on its own address.

## 1. Create it

In the Studio click **New artifact**, give it a name and you land in the editor with a starter page.

## 2. Edit and preview

- \`index.html\` is your home page; add more pages with **+** in the sidebar.
- \`style.css\` and \`script.js\` are shared by every page.
- The preview updates as you type, and links between pages work in the preview.
- Changes **save automatically** — watch the dot next to the Save button.

## 3. Publish

Click **Publish**, choose a subdomain (letters, numbers and single hyphens) and confirm. Your site is live at \`your-name.${BASE}\`.

Later edits stay private until you click **Publish update**. Use **History** to go back to any earlier version.

## Tips

- Paid plans can protect a site with a password.
- Ask the built-in AI (with your own API key) to make changes for you, then review them.
- Everything you publish can be taken offline again with **Unpublish**.`,
  },
  {
    slug: 'draw-and-share-a-network-diagram', category: 'guide', tags: ['diagrams', 'network', 'sharing'],
    title: 'Draw and share a network diagram',
    excerpt: 'Use the diagram editor’s icons and templates to map a network, then share a read-only link or export a PDF.',
    body: `The diagram editor is built for clear technical drawings: flowcharts, architectures and networks.

## Start from a template

Open **Diagrams → New diagram** and pick **Home network**. You get an internet connection, router, switch and devices already wired up.

## Add and connect

- **Click or drag** an icon from the left panel — router, switch, firewall, NAS, camera and more.
- Hover a shape and **drag from a blue dot** to another shape to connect them.
- **Double-click** a shape to rename it; add the IP address and model in the right panel.
- Select a link to label it ("1 Gbps", "Wi-Fi"), change the line style or the arrows.

Handy keys: **Ctrl+Z** undo, **Ctrl+D** duplicate, **Delete** remove, **0** fit to screen.

## Share it

Click **Share** and turn on the public link. People with the link can view (and, if you allow it, download) the diagram — they can't edit it or see your other work. Copy the **embed code** to put it on a website.

## Export

**Export → PDF** gives a print-ready file; PNG and SVG are great for docs and slides. Free plans include a small watermark; paid plans remove it.`,
  },
];

async function main() {
  if (!OWNER) throw new Error('Usage: node scripts/seed-library.js --owner <admin-username> [--draft]');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows: users } = await db.query('SELECT id,is_admin FROM users WHERE username=$1', [OWNER.toLowerCase()]);
    if (!users[0]) throw new Error(`No user named "${OWNER}"`);
    if (!users[0].is_admin) throw new Error(`"${OWNER}" is not an admin`);
    const owner = users[0].id;

    // Demo artifact (published on its own subdomain).
    const { rows: taken } = await db.query('SELECT id FROM artifacts WHERE subdomain=$1 UNION ALL SELECT id FROM note_workspaces WHERE slug=$1', [DEMO_SUB]);
    if (taken[0]) console.log(`• Demo artifact: "${DEMO_SUB}" already exists — left unchanged`);
    else {
      const hash = crypto.createHash('sha1').update(JSON.stringify(DEMO.pages) + DEMO.css + DEMO.js).digest('hex').slice(0, 16);
      await db.query(
        `INSERT INTO artifacts (user_id,name,type,pages,css,js,draft_hash,subdomain,status,review_status,live_pages,live_css,live_js,live_hash,published_at)
         VALUES ($1,$2,'web',$3,$4,$5,$6,$7,'published','approved',$3,$4,$5,$6,now())`,
        [owner, DEMO.name, JSON.stringify(DEMO.pages), DEMO.css, DEMO.js, hash, DEMO_SUB]);
      console.log(`• Demo artifact published at ${DEMO_URL}`);
    }

    for (const p of POSTS) {
      const { rowCount } = await db.query(
        `INSERT INTO library_posts (title,slug,excerpt,html_content,tags,published,category,content_format,demo_url,author_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'markdown',$8,$9) ON CONFLICT (slug) DO NOTHING`,
        [p.title, p.slug, p.excerpt, p.body, p.tags, PUBLISH, p.category, p.demo ? DEMO_URL : null, owner]);
      console.log(`• ${rowCount ? 'Added' : 'Exists, unchanged'}: ${p.title}`);
    }
  } finally { await db.end(); }
}

if (require.main === module) main().catch(e => { console.error(`Error: ${e.message}`); process.exit(1); });
module.exports = { POSTS, DEMO };

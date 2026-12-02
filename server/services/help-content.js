'use strict';

/**
 * Help Center content for connecting AI assistants. One source for the public
 * /help/connect-ai page (GET /api/help), the MCP `get_help` tool and the
 * "Still stuck?" form topics. Plain data: no user information.
 */

const C = require('../config');
const { AI_INSTRUCTIONS } = require('./integration-schema');

const mcpUrl = () => `${C.SITE_URL}/mcp`;

function guides() {
  const url = mcpUrl();
  return [
    {
      id: 'claude', title: 'Claude (web & desktop)', time: '2 minutes',
      needs: 'A Claude plan that supports custom connectors. Your Biswa site must be reachable over HTTPS.',
      steps: [
        { title: 'Open Connectors', text: 'In Claude, open Settings → Connectors.' },
        { title: 'Add a custom connector', text: `Choose “Add custom connector”, name it “Biswa Artifacts” and paste ${url}` },
        { title: 'Connect and sign in', text: 'Click Connect. A Biswa sign-in page opens: sign in and choose what Claude may do. Publishing is off unless you tick it.' },
        { title: 'Use it in a chat', text: 'Start a chat, turn the Biswa connector on in the tools menu and ask, for example, “List my notebooks”.' },
      ],
    },
    {
      id: 'claude-code', title: 'Claude Code', time: '1 minute',
      needs: 'Claude Code installed in a terminal.',
      steps: [
        { title: 'Add the server', text: `Run: claude mcp add --transport http biswa ${url}` },
        { title: 'Authenticate', text: 'Start Claude Code, type /mcp, pick “biswa” and choose Authenticate. Your browser opens the Biswa sign-in page.' },
        { title: 'Check it works', text: 'Ask: “Use biswa to list my artifacts.”' },
      ],
    },
    {
      id: 'chatgpt', title: 'ChatGPT', time: '3 minutes',
      needs: 'A ChatGPT plan with Developer mode for connectors. Your Biswa site must be reachable over HTTPS.',
      steps: [
        { title: 'Turn on Developer mode', text: 'In ChatGPT open Settings → Apps & Connectors → Advanced settings and turn on Developer mode.' },
        { title: 'Create the connector', text: `Choose Create, name it “Biswa Artifacts”, paste ${url} and pick OAuth as the authentication.` },
        { title: 'Sign in', text: 'Approve the Biswa sign-in page and choose the permissions.' },
        { title: 'Use it in a chat', text: 'In a new chat, open the tools menu, select the Biswa connector and ask for what you need.' },
      ],
    },
    {
      id: 'other', title: 'Other apps (Claude Desktop, Cursor, …)', time: '3 minutes',
      needs: 'An app that runs local MCP servers, and Node.js 20 or newer.',
      steps: [
        { title: 'Add the local connector', text: 'In the app’s MCP settings add a server with command “node”, argument “/path/to/Biswa-Artifact/scripts/mcp-server.js” and environment BISWA_API_URL set to ' + C.SITE_URL },
        { title: 'Ask for something', text: 'Ask the assistant to do something in Biswa. It replies with a sign-in link and a short code.' },
        { title: 'Approve the link', text: 'Open the link, check the code matches and approve. The connector picks up the sign-in by itself — nothing to copy.' },
      ],
    },
  ];
}

const FAQ = [
  { id: 'not-found', q: 'Claude or ChatGPT says the connector can’t be reached',
    a: 'They connect from the internet, so your Biswa address must be public and use HTTPS. Check the URL ends in /mcp and has no extra spaces. Local or private-network addresses only work with the local connector (Other apps).' },
  { id: 'sign-in-loop', q: 'The sign-in page keeps coming back, or says “Unknown application”',
    a: 'Remove the connector in Claude or ChatGPT and add it again — that registers a fresh app. Make sure you are signed in to the same Biswa account in the browser that opens, and that your email is verified.' },
  { id: 'verify-email', q: 'It says I must verify my email',
    a: 'Connecting apps needs a verified email. Open Settings, resend the verification email, click the link, then connect again.' },
  { id: 'permission', q: 'The assistant says it isn’t allowed to do something',
    a: 'Each connection only gets the permissions you ticked. Disconnect it in Settings → Connect Claude & ChatGPT, connect again and tick the missing permission (for example “Publish” or “Diagrams”).' },
  { id: 'cant-see', q: 'The assistant can’t see my notes, diagrams or artifacts',
    a: 'It can only see your own studio (plus artifacts shared with you). Check you signed in as the right account, that the connection has the “read” permissions, and that the connector is turned on in this chat.' },
  { id: 'limit', q: 'It says a limit was reached',
    a: 'Your plan’s limit for that item is full. The message includes an upgrade link and add-ons; you can also free up space by deleting or unpublishing something. Assistants are told not to retry.' },
  { id: 'code-expired', q: 'The sign-in code expired',
    a: 'Codes last 10 minutes. Ask the assistant again (or run “node scripts/mcp-server.js login”) to get a new link.' },
  { id: 'conflict', q: 'It says the notebook changed (409)',
    a: 'Someone saved a newer version. The assistant should re-read the notebook and merge your changes — ask it to “read the notebook again and try once more”.' },
  { id: 'disconnect', q: 'How do I stop an assistant from accessing my studio?',
    a: 'Settings → Connect Claude & ChatGPT → Connected apps → Disconnect. Access ends on its next request.' },
];

function prompts() {
  return {
    system: AI_INSTRUCTIONS,
    connection: `Connect to my Biswa Artifacts studio using the "Biswa Artifacts" connector (${mcpUrl()}). ` +
      'First call get_usage and list_notebooks to confirm you can see my studio, then tell me my plan and how many artifacts, notebooks and diagrams I have. ' +
      'Do not create, change, publish or delete anything until I ask.',
    starters: [
      { id: 'landing', title: 'Build a landing page', prompt: 'Using Biswa, create a new artifact called “Launch page”: a modern, responsive landing page with a hero, three feature cards and a contact section. Keep it as a draft and show me the result.' },
      { id: 'notes', title: 'Turn notes into a notebook', prompt: 'Using Biswa, create a notebook called “Meeting notes” from the text I paste next, with headings, a decisions list and a to-do checklist.' },
      { id: 'diagram', title: 'Draw my home network', prompt: 'Using Biswa, create a diagram called “Home network”: internet → router → switch, with a NAS, a desktop, a Wi-Fi access point and two phones. Label the links.' },
      { id: 'update', title: 'Update and publish an artifact', prompt: 'Using Biswa, find my artifact named “…”, change the headline to “…”, show me the change, and publish it only after I confirm.' },
      { id: 'summary', title: 'Summarise my studio', prompt: 'Using Biswa, list my artifacts, notebooks and diagrams, and tell me which ones I changed most recently.' },
    ],
  };
}

/** Everything the help page and get_help need, optionally narrowed to a topic. */
function helpContent(topic) {
  const all = { mcpUrl: mcpUrl(), siteUrl: C.SITE_URL, https: C.SITE_URL.startsWith('https://'), guides: guides(), faq: FAQ, prompts: prompts() };
  if (!topic) return all;
  const t = String(topic).toLowerCase();
  const guide = all.guides.find(g => g.id === t || g.title.toLowerCase().includes(t));
  const faq = all.faq.filter(f => f.id === t || f.q.toLowerCase().includes(t) || f.a.toLowerCase().includes(t));
  return { mcpUrl: all.mcpUrl, guides: guide ? [guide] : [], faq, prompts: t.includes('prompt') ? all.prompts : undefined };
}

module.exports = { helpContent, FAQ };

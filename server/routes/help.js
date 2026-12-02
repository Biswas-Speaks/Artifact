'use strict';

/**
 * Help Center API.
 *   GET /api/help?topic=        public guides, troubleshooting and prompts (also MCP get_help)
 *   GET /api/help/check         signed-in: account-side connection checks, each with a fix
 * Network reachability of /mcp is checked from the user's browser on the page.
 */

const C = require('../config');
const { helpContent } = require('../services/help-content');
const { getEntitlements } = require('../entitlements');

module.exports = function register(router, { q, requireDB, requireAuth, wrap }) {
  router.get('/help', (req, res) => {
    const topic = typeof req.query.topic === 'string' ? req.query.topic.slice(0, 60) : '';
    res.set('Cache-Control', 'public, max-age=300').json(helpContent(topic));
  });

  router.get('/help/check', requireDB, requireAuth, wrap(async (req, res) => {
    const checks = [];
    const add = (id, status, title, detail, fix) => checks.push({ id, status, title, detail, ...(fix ? { fix } : {}) });

    const { rows: [user] } = await q('SELECT email_verified FROM users WHERE id=$1', [req.uid]);
    add('signed-in', 'pass', 'Signed in to Biswa', 'You are signed in.');
    if (user?.email_verified) add('email', 'pass', 'Email verified', 'Apps can be connected to this account.');
    else add('email', 'fail', 'Email not verified', 'Connecting apps needs a verified email.', 'Open Settings and resend the verification email, then click the link.');

    const https = C.SITE_URL.startsWith('https://');
    if (https) add('https', 'pass', 'Secure address (HTTPS)', `${C.SITE_URL} can be reached by Claude and ChatGPT.`);
    else add('https', 'warn', 'No HTTPS on this server', `${C.SITE_URL} is not HTTPS. Claude.ai and ChatGPT only connect to public HTTPS addresses.`, 'Use Claude Code or the local connector (Other apps), or ask the site owner to enable HTTPS.');

    const { rows: conns } = await q(
      `SELECT t.client_id, t.scopes, t.last_used_at, t.created_at, COALESCE(c.name, t.name) AS name
       FROM api_tokens t LEFT JOIN oauth_clients c ON c.id=t.client_id
       WHERE t.user_id=$1 AND t.client_id IS NOT NULL AND t.revoked_at IS NULL AND t.refresh_expires_at>now()
       ORDER BY t.created_at DESC`, [req.uid]);
    if (!conns.length) {
      add('connected', 'warn', 'No assistant connected yet', 'No Claude, ChatGPT or other app is connected to your account.', 'Follow one of the guides below, then run this check again.');
    } else {
      for (const c of conns) {
        const name = String(c.name).replace(/^Connected app: /, '');
        const used = c.last_used_at ? `last used ${new Date(c.last_used_at).toISOString()}` : 'not used yet';
        add(`app-${c.client_id}`, c.last_used_at ? 'pass' : 'warn', `${name} is connected`, `Connected ${new Date(c.created_at).toISOString()}, ${used}.`,
          c.last_used_at ? undefined : 'Turn the connector on in a chat and ask “list my notebooks”.');
        const missing = ['artifacts:write', 'notes:write', 'diagrams:write'].filter(s => !c.scopes.includes(s));
        if (missing.length) add(`scopes-${c.client_id}`, 'warn', `${name} can’t create everything`, `Missing permissions: ${missing.join(', ')}.`, 'Disconnect it in Settings and connect again, ticking the missing permissions.');
        if (!c.scopes.some(s => s.endsWith(':publish'))) add(`publish-${c.client_id}`, 'info', `${name} can’t publish`, 'Publishing was not allowed (the safe default).', 'Connect again and tick a publish permission if you want the assistant to publish.');
      }
    }

    const { limits } = await getEntitlements(req.uid);
    const { rows: [use] } = await q(`SELECT
      (SELECT COUNT(*) FROM artifacts WHERE user_id=$1)::int AS artifacts,
      (SELECT COUNT(*) FROM diagrams WHERE user_id=$1)::int AS diagrams`, [req.uid]);
    const full = [['artifacts', use.artifacts, limits.artifacts], ['diagrams', use.diagrams, limits.diagrams]].filter(([, u, m]) => u >= m);
    if (full.length) add('limits', 'warn', 'A plan limit is full', full.map(([k, u, m]) => `${k}: ${u} of ${m}`).join(', ') + '. New items of this kind will be refused.', 'Delete or unpublish something, add an add-on, or upgrade on the Pricing page.');
    else add('limits', 'pass', 'Room to create', `Artifacts ${use.artifacts}/${limits.artifacts}, diagrams ${use.diagrams}/${limits.diagrams}.`);

    res.set('Cache-Control', 'no-store').json({ checks, mcpUrl: `${C.SITE_URL}/mcp`, checkedAt: new Date().toISOString() });
  }));
};

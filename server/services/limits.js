'use strict';
/**
 * server/services/limits.js
 * One error shape for every plan limit, so the web app, the REST API and the
 * MCP connector can all say "limit reached" the same way and offer an upgrade.
 *
 * Response body (status 402 unless stated):
 *   { error, code: 'LIMIT_REACHED',
 *     limit: { key, label, used, max, unit, upgradeUrl, addons, manageUrl } }
 */
const C = require('../config');

/** Human label, unit, add-ons that raise it and where the user can free space. */
const LIMITS = Object.freeze({
  artifacts:     { label: 'artifacts',                  unit: '',   addons: ['artifact_week', 'artifact_pack'], manage: '/artifacts' },
  published:     { label: 'published sites',            unit: '',   addons: ['publish_boost', 'artifact_week'], manage: '/published' },
  diagrams:      { label: 'diagrams',                   unit: '',   addons: ['diagram_pack'],                   manage: '/diagrams' },
  images:        { label: 'images',                     unit: '',   addons: ['storage_boost'],                  manage: '/images' },
  imageMB:       { label: 'image storage',              unit: 'MB', addons: ['storage_boost'],                  manage: '/images' },
  fileMB:        { label: 'file storage',               unit: 'MB', addons: ['storage_boost'],                  manage: '/files' },
  collaborators: { label: 'collaborators per artifact', unit: '',   addons: ['team_seat'],                      manage: null },
  notebooks:     { label: 'notebooks',                  unit: '',   addons: [],                                 manage: '/notes' },
  apiTokens:     { label: 'API tokens',                 unit: '',   addons: [],                                 manage: '/settings' },
  aiPerDay:      { label: 'AI generations per day',     unit: '',   addons: ['ai_pack'],                        manage: null },
  artifactKB:    { label: 'artifact size',              unit: 'KB', addons: [],                                 manage: null },
  proxyRoutes:   { label: 'secret proxies',             unit: '',   addons: [],                                 manage: null },
});

/**
 * Build the error. Throw it from any route; the global error handler and
 * userWrite() both forward `code` and `limit` to the client.
 */
function limitError(key, used, max, message, status = 402) {
  const info = LIMITS[key] || { label: key, unit: '', addons: [], manage: null };
  const unit = info.unit ? ` ${info.unit}` : '';
  const text = message ||
    `Limit reached: you have used ${used}${unit} of ${max}${unit} ${info.label} on your plan. Upgrade your plan or add an add-on to get more.`;
  return Object.assign(new Error(text), {
    status,
    code: 'LIMIT_REACHED',
    limit: {
      key, label: info.label, used: Number(used), max: Number(max), unit: info.unit,
      upgradeUrl: `${C.SITE_URL}/pricing?limit=${encodeURIComponent(key)}`,
      addons: info.addons,
      manageUrl: info.manage ? C.SITE_URL + info.manage : null,
    },
  });
}

/** Extra fields to copy from an error into a JSON error response. */
const errorExtras = err => (err && err.code === 'LIMIT_REACHED' ? { code: err.code, limit: err.limit } : {});

/** Plain-language note for AI assistants (MCP): what happened and what to tell the user. */
function assistantNote(payload) {
  if (payload?.code !== 'LIMIT_REACHED' || !payload.limit) return '';
  const l = payload.limit;
  return `\n\nThe user has reached their ${l.label} limit (${l.used}/${l.max}${l.unit ? ' ' + l.unit : ''}). ` +
    `Do not retry. Tell the user plainly, and give them this link to upgrade or buy an add-on: ${l.upgradeUrl}` +
    (l.manageUrl ? ` They can also free up space at ${l.manageUrl}.` : '');
}

module.exports = { LIMITS, limitError, errorExtras, assistantNote };

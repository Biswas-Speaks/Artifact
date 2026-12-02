'use strict';
/**
 * Neronote page styles and templates on the server. The validation rules live
 * in shared/page-style.mjs (also used by the app and public pages).
 */
const path = require('path');
const { pathToFileURL } = require('url');

let shared;
/** Lazy-load the ESM modules shared with the frontend. */
function load() {
  shared ??= Promise.all([
    import(pathToFileURL(path.join(__dirname, '../../shared/page-style.mjs')).href),
    import(pathToFileURL(path.join(__dirname, '../../shared/note-templates.mjs')).href),
  ]).then(([style, templates]) => ({ ...style, ...templates }));
  return shared;
}

const MAX_TEMPLATES = 50;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/**
 * Validate a page style sent by `uid`. A background image must be one of the
 * caller's own uploads; its URL always comes from the database. Keeping the
 * image already on the notebook (`previous`) is allowed for other editors.
 * With `dropForeignImage`, an image that isn't the caller's is removed instead
 * of refused (used when saving someone else's notebook as a template).
 */
async function resolveStyle(query, uid, input, previous = null, { dropForeignImage = false } = {}) {
  const { normalizePageStyle, safeImageUrl } = await load();
  const result = normalizePageStyle(input);
  if (!result.ok) throw fail(result.error);
  const style = result.style;
  if (style.image) {
    const prev = previous && typeof previous === 'object' ? previous.image : null;
    if (prev && prev.id === style.image.id && safeImageUrl(prev.url)) {
      style.image.url = prev.url;
    } else {
      const { rows } = await query('SELECT url FROM images WHERE id=$1 AND user_id=$2', [style.image.id, uid]);
      if (!rows[0] || !safeImageUrl(rows[0].url)) {
        if (dropForeignImage) style.image = null;
        else throw fail('Pick one of your own uploaded images for the background');
      } else {
        style.image.url = rows[0].url;
      }
    }
  }
  return style;
}

/** Normalised style for output (stored styles are trusted but re-checked). */
async function outputStyle(stored) {
  const { normalizePageStyle } = await load();
  const result = normalizePageStyle(stored ?? null);
  return result.ok ? result.style : normalizePageStyle(null).style;
}

/** Validate a template name and body; returns trimmed values. */
function checkTemplate({ name, body }, maxBytes) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) throw fail('Give the template a name (up to 80 characters)');
  if (typeof body !== 'string' || Buffer.byteLength(body) > maxBytes) throw fail('Template text is missing or too large');
  return { name: name.trim(), body };
}

module.exports = { load, resolveStyle, outputStyle, checkTemplate, MAX_TEMPLATES };

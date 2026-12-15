// @ts-check
// Build gate, run by `npm run build` after `astro build`. It fails the build when
// the output is not fit to publish:
//   1. any text file still carries an unfilled "[ complete ... ]" field;
//   2. a page or an SVG file runs script or asks another host for anything: a
//      script element other than a JSON-LD data block, an inline event handler,
//      a javascript: URL, a meta refresh, a shipped script file, or a resource
//      URL (src, srcset, imagesrcset, poster, data, action, a fetching link,
//      href outside plain links, CSS url(), image-set() and @import) that points
//      off-site, or a markup or CSS file that cannot be read as text (NUL byte);
//   3. security.txt is missing, has no valid Expires field, or expires within
//      60 days (RFC 9116: an expired file must not be used);
//   4. security.txt names an Encryption key on this site that is not a key.
//
// Check 2 is a text scan with a small tag reader, not a browser. It is written
// to fail closed (markup it cannot account for is a problem) and it guards
// against an accident: a component or a dependency that adds a script, a web
// font or a tracker. It does not stop someone who writes a page to evade it.
// Node built-ins only. Nothing in this file is shipped to the site.
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(process.argv[2] ?? fileURLToPath(new URL('../dist', import.meta.url)));
const MIN_DAYS_LEFT = 60;
const PLACEHOLDER = /\[\s*complete\b/gi;
const MARKUP_EXT = new Set(['.html', '.htm', '.xhtml', '.svg', '.xml']);
const SCRIPT_EXT = new Set(['.js', '.mjs', '.cjs', '.wasm']);
// link relations that make the browser fetch nothing
const PASSIVE_REL = new Set(['canonical', 'alternate', 'author', 'license', 'me', 'help', 'next', 'prev']);
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i;

/** @type {string[]} */
const problems = [];

/** @param {string} dir @returns {Promise<string[]>} */
async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])),
  );
  return files.flat();
}

/** Text of a file, or null when it is missing or binary (holds a NUL byte). @param {string} file */
async function text(file) {
  try {
    const buf = await readFile(file);
    return buf.includes(0) ? null : buf.toString('utf8');
  } catch {
    return null;
  }
}

/** @param {string} content @param {number} index */
const lineOf = (content, index) => content.slice(0, index).split('\n').length;

/** @param {string} content @param {string} name */
const fields = (content, name) =>
  content
    .split('\n')
    .filter((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`))
    .map((l) => l.slice(name.length + 1).trim());

let files;
try {
  files = await walk(dist);
} catch {
  console.error(`check-dist: ${dist} does not exist; run the build first`);
  process.exit(1);
}

// The site's own host, with and without www: from CNAME, else from security.txt.
const securityTxt = await text(join(dist, '.well-known', 'security.txt'));
const cname = ((await text(join(dist, 'CNAME'))) ?? '').trim().toLowerCase();
const canonical = securityTxt ? URL.parse(fields(securityTxt, 'Canonical')[0] ?? '') : null;
const host = (cname || canonical?.hostname || '').replace(/^www\./, '');
const siteHosts = new Set(host ? [host, `www.${host}`] : []);
const base = `https://${host || 'site.invalid'}/`;
if (!host) problems.push('cannot tell the site host (no CNAME, no Canonical): every absolute URL counts as off-site');

/**
 * Why a URL in a place where the browser fetches must not be published, or null.
 * @param {string} raw
 */
function offSite(raw) {
  const value = raw.replace(/[\t\n\r]/g, '').trim();
  if (value === '' || value.startsWith('#')) return null;
  const url = URL.parse(value, base);
  if (!url) return 'cannot be parsed';
  if (url.protocol === 'data:') return null;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return `has the scheme ${url.protocol}`;
  return siteHosts.has(url.hostname.toLowerCase()) ? null : `points at ${url.hostname}`;
}

/** @param {string} where @param {string} css */
function checkCss(where, css) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const targets = [
    ...plain.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/gi),
    ...plain.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)')/gi),
  ].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
  // image-set() also takes a bare string as an image URL: image-set("a.png" 1x)
  for (const set of plain.matchAll(/image-set\(((?:"[^"]*"|'[^']*'|[^;}"'])*)/gi)) {
    for (const s of set[1].matchAll(/(url\(\s*)?(?:"([^"]*)"|'([^']*)')/gi)) {
      if (!s[1]) targets.push(s[2] ?? s[3] ?? ''); // url("...") is already in the list
    }
  }
  for (const target of targets) {
    const why = offSite(target);
    if (why) problems.push(`${where}: CSS loads ${target.trim().slice(0, 60)}, which ${why}`);
  }
}

/** @param {string} name @param {string} content */
function checkMarkup(name, content) {
  const TAG = /<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let scripts = 0;
  for (const tag of content.matchAll(TAG)) {
    const el = tag[1].toLowerCase();
    const where = `${name}:${lineOf(content, tag.index)}: <${el}>`;
    /** @type {Map<string, string>} */
    const attrs = new Map();
    for (const a of tag[2].matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      attrs.set(a[1].toLowerCase(), a[2] ?? a[3] ?? a[4] ?? '');
    }
    /** @param {string} attr @param {string} [value] */
    const mustBeOnSite = (attr, value = attrs.get(attr)) => {
      const why = value === undefined ? null : offSite(value);
      if (why) problems.push(`${where} ${attr}="${value?.trim().slice(0, 60)}" ${why}`);
    };

    if (el === 'script') {
      scripts += 1;
      const dataBlock = (attrs.get('type') ?? '').trim().toLowerCase() === 'application/ld+json';
      if (!dataBlock || attrs.has('src')) problems.push(`${where} script element (only a JSON-LD data block is allowed)`);
    }
    if (el === 'meta' && (attrs.get('http-equiv') ?? '').trim().toLowerCase() === 'refresh') {
      problems.push(`${where} meta refresh`);
    }
    for (const [attr, value] of attrs) {
      if (attr.startsWith('on')) problems.push(`${where} inline event handler ${attr}`);
      if (/^(javascript|vbscript):/i.test(value.replace(/[\s\0]/g, ''))) problems.push(`${where} ${attr} holds a script URL`);
    }
    for (const attr of ['src', 'poster', 'data', 'action', 'formaction', 'background', 'manifest', 'ping']) mustBeOnSite(attr);
    for (const attr of ['srcset', 'imagesrcset']) {
      for (const candidate of (attrs.get(attr) ?? '').split(',')) mustBeOnSite(attr, candidate.trim().split(/\s+/)[0]);
    }
    const rels = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const plainLink = el === 'a' || el === 'area' || (el === 'link' && rels.length > 0 && rels.every((r) => PASSIVE_REL.has(r)));
    if (!plainLink) for (const attr of ['href', 'xlink:href']) mustBeOnSite(attr);
    if (attrs.has('style')) checkCss(`${where} style attribute`, attrs.get('style') ?? '');
  }
  // Fail closed: script markup that the tag reader did not see as a tag.
  const mentions = content.match(/<script\b/gi)?.length ?? 0;
  if (mentions !== scripts) problems.push(`${name}: ${mentions} "<script" in the text, ${scripts} read as tags`);
  for (const style of content.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    checkCss(`${name}:${lineOf(content, style.index)}: <style>`, style[1]);
  }
}

for (const file of files) {
  const name = relative(dist, file);
  const ext = extname(file).toLowerCase();
  if (SCRIPT_EXT.has(ext)) problems.push(`${name}: a script file is shipped; the site is meant to have none`);
  const content = await text(file);
  if (content === null) {
    // Binary (images, fonts) is skipped, but a page or a stylesheet with a NUL
    // byte would be skipped too and the browser would still render it.
    if (MARKUP_EXT.has(ext) || ext === '.css') problems.push(`${name}: holds a NUL byte, so it cannot be checked as text`);
    continue;
  }
  for (const hit of content.matchAll(PLACEHOLDER)) {
    const shown = content.slice(hit.index, hit.index + 60).replace(/\s+/g, ' ').trim();
    problems.push(`${name}:${lineOf(content, hit.index)}: unfilled placeholder: ${shown}`);
  }
  if (MARKUP_EXT.has(ext) || /^\s*(<!doctype html|<html|<svg|<\?xml)/i.test(content)) checkMarkup(name, content);
  if (ext === '.css') checkCss(name, content);
}

if (securityTxt === null) {
  problems.push('.well-known/security.txt: missing');
} else {
  const expires = fields(securityTxt, 'Expires');
  const when = expires.length === 1 && RFC3339.test(expires[0]) ? Date.parse(expires[0]) : NaN;
  if (Number.isNaN(when)) {
    problems.push('.well-known/security.txt: exactly one Expires field in RFC 3339 form is required');
  } else {
    const daysLeft = Math.trunc((when - Date.now()) / 86_400_000);
    if (daysLeft < MIN_DAYS_LEFT) {
      problems.push(
        `.well-known/security.txt: Expires is ${daysLeft} day(s) away (${expires[0]}); ` +
          `refresh it, at least ${MIN_DAYS_LEFT} days must remain`,
      );
    }
  }

  for (const target of fields(securityTxt, 'Encryption')) {
    // Relative to Canonical. Local when the host is this site (with or without
    // www) or when the path exists in the output; anything else cannot be read here.
    const url = URL.parse(target, canonical?.href ?? base);
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) continue;
    const key = await text(join(dist, decodeURIComponent(url.pathname)));
    if (key === null && !siteHosts.has(url.hostname.toLowerCase())) continue;
    if (key === null || !key.includes('-----BEGIN PGP PUBLIC KEY BLOCK-----')) {
      problems.push(`.well-known/security.txt: Encryption points at ${url.pathname}, which is not a published PGP key`);
    }
  }
}

if (problems.length > 0) {
  console.error('check-dist: the build output is not fit to publish:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`check-dist: ok (${files.length} files: no placeholder, no script, nothing loaded off-site, security.txt valid)`);

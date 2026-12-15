// @ts-check
// Fixture tests for the build gate. Run: npm test
// Each case writes a small output folder and runs scripts/check-dist.mjs on it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const gate = fileURLToPath(new URL('./check-dist.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'check-dist-'));
after(() => rmSync(root, { recursive: true, force: true }));

/** @param {number} days */
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const security = (expires = `Expires: ${inDays(200)}\n`, extra = '') =>
  `Contact: mailto:security@example.org\n${expires}${extra}Canonical: https://example.org/.well-known/security.txt\n`;
const page = (body = '<p>fine</p>', head = '') =>
  `<!doctype html>\n<html><head><meta charset="utf-8">${head}</head>\n<body>${body}</body></html>\n`;
const KEY = '-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nxx\n-----END PGP PUBLIC KEY BLOCK-----\n';

let count = 0;
/** @param {Record<string, string | Buffer | null>} files */
function run(files) {
  const dir = join(root, String((count += 1)));
  /** @type {Record<string, string | Buffer | null>} */
  const all = { CNAME: 'example.org\n', 'index.html': page(), '.well-known/security.txt': security(), ...files };
  for (const [name, content] of Object.entries(all)) {
    if (content === null) continue;
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  const result = spawnSync(process.execPath, [gate, dir], { encoding: 'utf8' });
  return { status: result.status, out: result.stdout + result.stderr };
}
/** @param {string} name @param {Record<string, string | Buffer | null>} files */
const passes = (name, files) =>
  test(`passes: ${name}`, () => {
    const r = run(files);
    assert.equal(r.status, 0, r.out);
  });
/** @param {string} name @param {Record<string, string | Buffer | null>} files @param {RegExp} pattern */
const fails = (name, files, pattern) =>
  test(`fails: ${name}`, () => {
    const r = run(files);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, pattern);
  });

passes('a clean page', {});
passes('a JSON-LD data block', { 'index.html': page('', '<script type="application/ld+json">{"@context":"https://schema.org"}</script>') });
passes('on-site and data: resources, canonical link, outgoing plain link', {
  'index.html': page(
    '<img src="/og.png" srcset="/a.png 1x, https://www.example.org/b.png 2x"><img src="data:image/png;base64,AAAA"><a href="https://elsewhere.example/">out</a>',
    '<link rel="canonical" href="https://example.org/"><link rel="stylesheet" href="/_astro/x.css"><link rel="icon" href="https://example.org/favicon.svg">',
  ),
  '_astro/x.css': '/*! see https://tailwindcss.com */ @font-face{src:url(/_astro/f.woff2),url("data:font/woff2;base64,AAAA")}',
});
passes('image-set() with on-site images and a type()', {
  '_astro/x.css': 'body{background:image-set(url("/a.avif") type("image/avif"), "/a.png" 1x, "data:image/png;base64,AAAA" 2x)}',
});
passes('a binary file that happens to hold the marker', { 'og.png': Buffer.from([0x89, 0x50, 0, ...Buffer.from('[ complete: x ]')]) });
passes('Expires 61 days away', { '.well-known/security.txt': security(`Expires: ${inDays(61)}\n`) });
passes('an Encryption key that is a key (www host, relative URL)', {
  '.well-known/security.txt': security(undefined, 'Encryption: https://www.example.org/key.asc\nEncryption: /pgp.txt\n'),
  'key.asc': KEY,
  'pgp.txt': KEY,
});
passes('an Encryption key hosted elsewhere (cannot be read here)', {
  '.well-known/security.txt': security(undefined, 'Encryption: https://keys.elsewhere.example/key.asc\n'),
});

fails('placeholder in a page', { 'index.html': page('<span>[ complete: 40-char key fingerprint ]</span>') }, /unfilled placeholder/);
fails('placeholder in a file with an unusual extension', { 'key.asc': 'Fingerprint: [ complete before launch ]\n' }, /key\.asc:1: unfilled placeholder/);
fails('placeholder in upper-case file name, upper-case marker', { 'PGP.TXT': '[ COMPLETE ]\n' }, /PGP\.TXT:1/);
fails('placeholder split over two lines', { 'index.html': page('<span>[\n  complete: legal entity ]</span>') }, /unfilled placeholder/);

fails('a script element', { 'index.html': page('<script>alert(1)</script>') }, /script element/);
fails('an external script', { 'index.html': page('', '<script src="https://cdn.elsewhere.example/a.js"></script>') }, /script element/);
fails('a JSON-LD block with src', { 'index.html': page('', '<script type="application/ld+json" src="/a.json"></script>') }, /script element/);
fails('a script element in upper case', { 'index.html': page('<SCRIPT>alert(1)</SCRIPT>') }, /script element/);
fails('a shipped script file', { '_astro/app.js': 'console.log(1)\n' }, /script file is shipped/);
fails('an inline event handler', { 'index.html': page('<img src="/a.png" onerror="x()">') }, /inline event handler onerror/);
fails('a javascript: URL', { 'index.html': page('<a href="java\tscript:alert(1)">x</a>') }, /script URL/);
fails('a meta refresh', { 'index.html': page('', '<meta http-equiv="Refresh" content="0;url=https://elsewhere.example/">') }, /meta refresh/);

fails('an external stylesheet', { 'index.html': page('', '<link rel="stylesheet" href="https://fonts.elsewhere.example/css">') }, /href=.*points at fonts\.elsewhere\.example/);
fails('a preconnect hint', { 'index.html': page('', '<link rel="preconnect" href="//cdn.elsewhere.example">') }, /points at cdn\.elsewhere\.example/);
fails('an external image', { 'index.html': page('<img src="https://img.elsewhere.example/p.gif">') }, /src=.*points at img\.elsewhere\.example/);
fails('an external image in srcset', { 'index.html': page('<img src="/a.png" srcset="/a.png 1x, https://img.elsewhere.example/b.png 2x">') }, /srcset=.*points at img\.elsewhere\.example/);
fails('an external image in imagesrcset', { 'index.html': page('', '<link rel="preload" as="image" href="/a.png" imagesrcset="/a.png 1x, https://img.elsewhere.example/b.png 2x">') }, /imagesrcset=.*points at img\.elsewhere\.example/);
fails('a form posting elsewhere', { 'index.html': page('<form action="https://collect.elsewhere.example/f"></form>') }, /action=.*points at collect\.elsewhere\.example/);
fails('an external frame', { 'index.html': page('<iframe src="https://video.elsewhere.example/e"></iframe>') }, /points at video\.elsewhere\.example/);
fails('url() in a stylesheet', { '_astro/x.css': 'body{background:url("https://img.elsewhere.example/bg.png")}' }, /CSS loads .*points at img\.elsewhere\.example/);
fails('@import in a stylesheet', { '_astro/x.css': '@import "https://fonts.elsewhere.example/css";' }, /CSS loads .*points at fonts\.elsewhere\.example/);
fails('a bare string in image-set()', { '_astro/x.css': 'body{background:image-set("data:image/png;base64,AAAA" 1x, "https://img.elsewhere.example/a.png" 2x)}' }, /CSS loads .*points at img\.elsewhere\.example/);
fails('a page that holds a NUL byte', { 'index.html': Buffer.concat([Buffer.from(page('<script>alert(1)</script>')), Buffer.from([0])]) }, /index\.html: holds a NUL byte/);
fails('a stylesheet that holds a NUL byte', { '_astro/x.css': Buffer.from([0x62, 0x6f, 0x64, 0x79, 0x7b, 0x7d, 0]) }, /x\.css: holds a NUL byte/);
fails('url() in a style element', { 'index.html': page('', '<style>@font-face{src:url(//fonts.elsewhere.example/f.woff2)}</style>') }, /<style>: CSS loads/);
fails('url() in a style attribute', { 'index.html': page('<div style="background:url(https://img.elsewhere.example/b.png)"></div>') }, /style attribute: CSS loads/);
fails('a page with the extension .htm', { 'old.htm': page('<script>alert(1)</script>') }, /old\.htm.*script element/);
fails('script in an SVG file', { 'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><script>x()</script></svg>\n' }, /logo\.svg.*(script element|inline event handler)/);
fails('an external image in an SVG file', { 'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://img.elsewhere.example/a.png"/></svg>\n' }, /logo\.svg.*points at img\.elsewhere\.example/);

fails('Expires 32 days away', { '.well-known/security.txt': security(`Expires: ${inDays(32)}\n`) }, /Expires is 3[12] day/);
fails('Expires in the past', { '.well-known/security.txt': security(`Expires: ${inDays(-1)}\n`) }, /Expires is /);
fails('no Expires', { '.well-known/security.txt': security('') }, /Expires field/);
fails('Expires not in RFC 3339 form', { '.well-known/security.txt': security('Expires: 1 Nov 2027\n') }, /Expires field/);
fails('no security.txt', { '.well-known/security.txt': null }, /security\.txt: missing/);
fails('Encryption pointing at a placeholder (www host, .asc)', {
  '.well-known/security.txt': security(undefined, 'Encryption: https://www.example.org/key.asc\n'),
  'key.asc': 'replace me\n',
}, /not a published PGP key/);
fails('Encryption pointing at a missing local file', {
  '.well-known/security.txt': security(undefined, 'Encryption: /pgp.txt\n'),
}, /not a published PGP key/);

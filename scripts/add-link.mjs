// Saves a link as a Markdown bookmark in content/findings/.
//
//   npm run add -- https://example.com "why I saved it"
//
// The "Save link" GitHub Action runs this too, passing ISSUE_TITLE / ISSUE_BODY.
// Text taken from a website only ever goes into frontmatter (which the site
// escapes), never into the Markdown body, so a page cannot inject HTML here.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { BlockList } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(ROOT, 'content', 'findings');
const CONTENT_DIRS = [OUT_DIR, join(ROOT, 'content', 'websites')];
const LOGO_DIR = join(ROOT, 'public', 'logos');
const MAX_BYTES = 3_000_000;
const MAX_LOGO_BYTES = 200_000;
const TRACKING = /^(utm_.+|fbclid|gclid|igshid|mc_cid|mc_eid|si|ref_src)$/i;

// ---------- input ----------

export function cleanUrl(raw) {
  const url = new URL(raw);
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only http and https links can be saved.');
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  return url.href;
}

/** Same page, ignoring http/https, www, trailing slash and #fragment. */
export function urlKey(raw) {
  const u = new URL(cleanUrl(raw));
  return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + u.search).toLowerCase();
}

/** Note text may contain "category: X", "tags: a, b" and "important" on their own lines. */
export function parseNote(text = '') {
  const out = { note: '', category: '', tags: [], important: false };
  const rest = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const m = line.match(/^\s*(category|tags)\s*:\s*(.+?)\s*$/i);
    if (m && m[1].toLowerCase() === 'category') out.category = m[2];
    else if (m) out.tags = m[2].split(',').map(tagify).filter(Boolean);
    else if (/^\s*important\s*$/i.test(line)) out.important = true;
    else rest.push(line);
  }
  out.note = rest.join('\n').trim();
  return out;
}

// ---------- html ----------

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™' };

export function cleanText(s = '', max = 400) {
  const text = String(s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e) => {
      if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
      const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max).replace(/\s+\S*$/, '') + '…' : text;
}

export function parseHtml(html, pageUrl) {
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const attrs = {};
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
    }
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content && !meta[key]) meta[key] = attrs.content;
  }

  const body = html.replace(/<(script|style|noscript|svg|nav|footer|template)\b[\s\S]*?<\/\1>/gi, ' ');
  const highlights = [];
  for (const m of body.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)) {
    const t = cleanText(m[1], 140);
    if (t.length >= 12 && !/cookie|subscribe|newsletter|sign up|log ?in/i.test(t) && !highlights.includes(t)) highlights.push(t);
    if (highlights.length === 8) break;
  }
  const paragraph = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => cleanText(m[1])).find((t) => t.length > 60);

  let image = '';
  try {
    const raw = cleanText(meta['og:image:secure_url'] || meta['og:image'] || meta['twitter:image'] || '', 2000);
    const u = raw && new URL(raw, pageUrl);
    if (u && u.protocol === 'https:') image = u.href;
  } catch { /* a malformed image link is not worth failing over */ }

  return {
    title: cleanText(meta['og:title'] || meta['twitter:title'] || html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1], 160),
    description: cleanText(meta['og:description'] || meta.description || meta['twitter:description'] || paragraph || ''),
    site: cleanText(meta['og:site_name'] || '', 80),
    author: cleanText(/^https?:/.test(meta.author || '') ? '' : meta.author, 80),
    tags: cleanText(meta.keywords || '', 600).split(',').map(tagify).filter((t) => t && t.length <= 30).slice(0, 6),
    image,
    highlights,
  };
}

// ---------- fetching ----------

const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10]]) PRIVATE.addSubnet(net, bits, 'ipv6');

/** A page could redirect to this machine or its network, and the result is published. */
export async function assertPublic(href) {
  const { protocol, hostname } = new URL(href);
  if (!/^https?:$/.test(protocol)) throw new Error('only http and https links can be read');
  for (const { address, family } of await lookup(hostname.replace(/^\[|\]$/g, ''), { all: true })) {
    if (PRIVATE.check(address, family === 6 ? 'ipv6' : 'ipv4')) throw new Error('the link points to a private network');
  }
}

async function get(url, headers = {}) {
  const signal = AbortSignal.timeout(25_000);
  let res;
  for (let hop = 0; ; hop++) {
    await assertPublic(url);
    res = await fetch(url, {
      signal,
      redirect: 'manual',
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; bookmark-preview/1.0)',
        'accept-language': 'en,bn;q=0.8',
        ...headers,
      },
    });
    const next = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!next) break;
    await res.body?.cancel();
    if (hop === 10) throw new Error('the site redirects too many times');
    const target = new URL(next, url);
    // Never hand the GitHub token to another site.
    if (target.origin !== new URL(url).origin) headers = { ...headers, authorization: undefined };
    url = target.href;
  }
  if (!res.ok) throw new Error(`the site answered ${res.status}`);
  return res;
}

async function readBytes(res, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    chunks.push(chunk);
    if ((size += chunk.length) > max) break;
  }
  return Buffer.concat(chunks);
}

async function readText(res) {
  const buf = await readBytes(res, MAX_BYTES);
  const charset = res.headers.get('content-type')?.match(/charset=["']?([\w-]+)/i)?.[1]
    || buf.subarray(0, 2048).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] || 'utf-8';
  try { return new TextDecoder(charset).decode(buf); } catch { return buf.toString('utf8'); }
}

async function fromGitHub(url) {
  const [owner, repo, ...more] = url.pathname.split('/').filter(Boolean);
  if (!/(^|\.)github\.com$/.test(url.hostname) || !repo || more.length) return null;
  const token = process.env.GITHUB_TOKEN;
  const res = await get(`https://api.github.com/repos/${owner}/${repo.replace(/\.git$/, '')}`, {
    accept: 'application/vnd.github+json',
    ...(token && { authorization: `Bearer ${token}` }),
  });
  const r = await res.json();
  return {
    title: r.name,
    description: cleanText(r.description || ''),
    site: 'GitHub',
    author: r.owner.login,
    tags: (r.topics || []).slice(0, 6),
    image: `https://opengraph.githubassets.com/1/${r.full_name}`,
    highlights: [
      r.language && `Language: ${r.language}`,
      `Stars when saved: ${r.stargazers_count.toLocaleString('en-US')}`,
      r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' && `License: ${r.license.spdx_id}`,
      /^https?:/.test(r.homepage || '') && `Website: ${r.homepage}`,
      r.archived && 'This project is archived',
    ].filter(Boolean),
  };
}

async function fromYouTube(url) {
  if (!/(^|\.)(youtube\.com|youtu\.be)$/.test(url.hostname)) return null;
  const r = await (await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`)).json();
  return { title: cleanText(r.title, 160), description: `Video by ${cleanText(r.author_name, 80)}`, site: 'YouTube', author: cleanText(r.author_name, 80), tags: ['video'], image: r.thumbnail_url, highlights: [], category: 'Video' };
}

export async function describe(href) {
  const url = new URL(href);
  for (const source of [fromGitHub, fromYouTube]) {
    try {
      const info = await source(url);
      if (info) return info;
    } catch { /* fall through to reading the page itself */ }
  }
  const res = await get(href, { accept: 'text/html,application/xhtml+xml,*/*;q=0.5' });
  if (!/html/i.test(res.headers.get('content-type') || 'text/html')) {
    await res.body?.cancel();
    return { title: decodeURIComponent(url.pathname.split('/').pop() || url.hostname) };
  }
  return parseHtml(await readText(res), res.url || href);
}

// ---------- logos ----------

/** File type from the bytes themselves. SVG is refused: it can carry scripts, and we host these files. */
export function imageType(buf) {
  const hex = buf.subarray(0, 12).toString('hex');
  if (hex.startsWith('89504e470d0a1a0a')) return 'png';
  if (hex.startsWith('ffd8ff')) return 'jpg';
  if (hex.startsWith('00000100')) return 'ico';
  if (hex.startsWith('47494638')) return 'gif';
  if (hex.startsWith('52494646') && hex.endsWith('57454250')) return 'webp';
  return '';
}

/** Icon addresses named by a page, best first: the smallest that is still sharp at 64px. */
export function findIcons(html, pageUrl) {
  const icons = [];
  for (const [tag] of html.matchAll(/<link\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const attr = (name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'))?.slice(1).find(Boolean) ?? '';
    const rel = attr('rel').toLowerCase().split(/\s+/);
    const touch = rel.some((x) => x.startsWith('apple-touch-icon'));
    if (!touch && !rel.includes('icon')) continue;
    const size = parseInt(attr('sizes'), 10) || (touch ? 180 : 32);
    try { icons.push({ size, url: new URL(cleanText(attr('href'), 2000), pageUrl).href }); } catch { /* not an address */ }
  }
  const rank = ({ size }) => (size >= 64 ? size : 10_000 - size);
  return [...new Set([...icons.sort((a, b) => rank(a) - rank(b)).map((i) => i.url), new URL('/favicon.ico', pageUrl).href])];
}

/** Saves the website's logo once per domain. Returns the file name, or '' if there is none to use. */
export async function saveLogo(href) {
  const { origin, hostname } = new URL(href);
  const name = hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '');
  const saved = existsSync(LOGO_DIR) && readdirSync(LOGO_DIR).find((f) => f.replace(/\.[a-z]+$/, '') === name);
  if (saved) return saved;

  let icons = [`${origin}/favicon.ico`];
  try {
    const res = await get(`${origin}/`, { accept: 'text/html' });
    icons = findIcons(await readText(res), res.url || origin);
  } catch { /* still try the usual address */ }

  for (const icon of icons.slice(0, 5)) {
    try {
      const buf = await readBytes(await get(icon), MAX_LOGO_BYTES);
      const type = imageType(buf);
      if (!type || buf.length > MAX_LOGO_BYTES) continue;
      mkdirSync(LOGO_DIR, { recursive: true });
      writeFileSync(join(LOGO_DIR, `${name}.${type}`), buf);
      return `${name}.${type}`;
    } catch { /* try the next one */ }
  }
  return '';
}

/** npm run logos: fetches logos that are missing for links saved earlier. */
export async function saveMissingLogos() {
  for (const dir of CONTENT_DIRS.filter(existsSync)) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      const url = readFileSync(join(dir, file), 'utf8').match(/^url:\s*["']?(https?:[^"'\s]+)/m)?.[1];
      if (url) console.log(`${file}: ${await saveLogo(url) || 'no logo found'}`);
    }
  }
}

// ---------- writing ----------

export function slugify(s = '') {
  return String(s).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
}

/** Like slugify, but keeps Bangla and other scripts. */
export function tagify(s = '') {
  return String(s).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
}

const RULES = [
  ['AI', /\b(ai|a\.i\.|llms?|gpt\S*|chatgpt|claude|gemini|openai|anthropic|machine[ -]learning|artificial intelligence|neural|agents?|diffusion|text-to-\w+)\b/gi],
  ['Design', /\b(design|designers?|ui|ux|fonts?|typography|icons?|figma|illustrations?|colou?rs?|templates?|mockups?)\b/gi],
  ['Development', /\b(developers?|programming|code|coding|api|sdk|javascript|typescript|python|css|framework|library|database|devops|open[ -]source|github)\b/gi],
  ['Learning', /\b(courses?|tutorials?|learn|lessons?|university|education|guide|training)\b/gi],
];

export function guessCategory(info) {
  const text = [info.title, info.title, info.description, ...(info.tags || []), info.site].join(' ').replace(/-/g, ' ');
  const scored = RULES.map(([name, re]) => [name, (text.match(re) || []).length]).sort((a, b) => b[1] - a[1]);
  if (scored[0][1] > 0) return scored[0][0];
  return info.site === 'GitHub' ? 'Development' : 'Tools';
}

export function findExisting(href) {
  const key = urlKey(href);
  for (const dir of CONTENT_DIRS) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      const saved = readFileSync(join(dir, file), 'utf8').match(/^url:\s*["']?(https?:[^"'\s]+)/m)?.[1];
      if (saved && urlKey(saved) === key) return file.replace(/\.md$/, '');
    }
  }
  return null;
}

export function toMarkdown(b) {
  // JSON strings and arrays are valid YAML, so nothing needs hand-escaping.
  const front = Object.entries(b)
    .filter(([k, v]) => k !== 'note' && v && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
  return `---\n${front.join('\n')}\n---\n${b.note ? `\n${b.note}\n` : ''}`;
}

export async function save(rawUrl, noteText = '') {
  const url = cleanUrl(rawUrl);
  const existing = findExisting(url);
  if (existing) return { status: 'duplicate', slug: existing };

  const host = new URL(url).hostname.replace(/^www\./, '');
  const extra = parseNote(noteText);
  let info = {};
  let problem = '';
  try { info = await describe(url); } catch (e) { problem = e.cause?.code || e.message; }

  const title = info.title || host;
  let slug = slugify(title);
  // Titles in Bangla and other scripts leave little or nothing for a file name.
  if (slug.length < 3) slug = slugify(host);
  if (existsSync(join(OUT_DIR, `${slug}.md`))) slug += '-' + createHash('sha1').update(url).digest('hex').slice(0, 6);

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${slug}.md`), toMarkdown({
    title,
    description: info.description,
    url,
    category: extra.category || info.category || guessCategory({ ...info, title }),
    tags: [...new Set([...extra.tags, ...(info.tags || [])])],
    date: new Date().toISOString().slice(0, 10),
    importance: extra.important ? 'high' : 'normal',
    site: info.site,
    author: info.author,
    image: info.image,
    highlights: info.highlights,
    note: extra.note,
  }));
  await saveLogo(url).catch(() => ''); // a missing logo must not stop the save
  return { status: problem ? 'partial' : 'saved', slug, title, problem };
}

// ---------- command line ----------

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain && process.argv[2] === '--logos') {
  await saveMissingLogos();
} else if (isMain) {
  const fromIssue = process.env.ISSUE_TITLE !== undefined;
  const input = fromIssue ? process.env.ISSUE_TITLE : process.argv[2] || '';
  const note = fromIssue ? process.env.ISSUE_BODY || '' : process.argv.slice(3).join(' ');
  const link = input.match(/https?:\/\/\S+/)?.[0];
  if (!link) {
    console.error('Usage: npm run add -- https://example.com "optional note"');
    process.exit(1);
  }
  const r = await save(link, note);
  const page = `https://minjarul1.github.io/nexus/findings/${r.slug}/`;
  // The title comes from the website. As inline code it cannot @mention people or add links.
  const quoted = `\`${(r.title || '').replace(/`/g, "'")}\``;
  const message = {
    saved: `Saved ${quoted}. It will be live in about a minute: ${page}`,
    partial: `Saved the link, but could not read the website (${r.problem}), so only the basics were filled in. Edit content/findings/${r.slug}.md to add more: ${page}`,
    duplicate: `You already saved this link: ${page}`,
  }[r.status];
  console.log(message);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `status=${r.status}\nslug=${r.slug}\nmessage=${message.replace(/[\r\n]+/g, ' ')}\n`);
  }
}

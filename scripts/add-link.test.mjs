import test from 'node:test';
import assert from 'node:assert/strict';
import { assertPublic, cleanUrl, findIcons, guessCategory, imageType, parseHtml, parseNote, slugify, toMarkdown, urlKey } from './add-link.mjs';

test('strips tracking but keeps real parameters', () => {
  assert.equal(cleanUrl('https://a.com/x?utm_source=fb&id=2&fbclid=z'), 'https://a.com/x?id=2');
  assert.throws(() => cleanUrl('javascript:alert(1)'));
});

test('treats variants of one address as the same page', () => {
  assert.equal(urlKey('http://www.A.com/x/#top'), urlKey('https://a.com/x'));
  assert.notEqual(urlKey('https://a.com/?v=1'), urlKey('https://a.com/?v=2'));
});

test('reads metadata regardless of attribute order and quotes', () => {
  const info = parseHtml(`<title>Fallback</title>
    <meta content="Tom &amp; Jerry&#39;s > all" property="og:title"><meta name='description' content='Say "hi"'>
    <meta property="og:image" content="/pic.png"><h2>A useful <b>heading</b> here</h2>`, 'https://a.com/page');
  assert.equal(info.title, "Tom & Jerry's > all");
  assert.equal(info.description, 'Say "hi"');
  assert.equal(info.image, 'https://a.com/pic.png');
  assert.deepEqual(info.highlights, ['A useful heading here']);
});

test('reads options from the note', () => {
  assert.deepEqual(parseNote('Good for class\r\ncategory: Learning\ntags: My Tag, বাংলা\nimportant'), {
    note: 'Good for class', category: 'Learning', tags: ['my-tag', 'বাংলা'], important: true,
  });
});

test('keeps hostile titles inside one frontmatter value', () => {
  const md = toMarkdown({ title: 'x"\n---\nurl: evil', tags: [], note: 'mine' });
  assert.equal(md, '---\ntitle: "x\\"\\n---\\nurl: evil"\n---\n\nmine\n');
});

test('guesses categories and file names', () => {
  assert.equal(guessCategory({ title: 'Run LLMs locally' }), 'AI');
  assert.equal(guessCategory({ title: 'Email maintainers' }), 'Tools');
  assert.equal(slugify('বাংলা'), '');
  assert.equal(slugify('Hello, World!'), 'hello-world');
});

test('refuses to read private addresses', async () => {
  for (const url of ['http://127.0.0.1/', 'http://localhost:4321/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://2130706433/', 'file:///etc/passwd']) {
    await assert.rejects(assertPublic(url), undefined, url);
  }
  await assertPublic('https://1.1.1.1/');
});

test('only accepts real pictures as logos', () => {
  assert.equal(imageType(Buffer.from('89504e470d0a1a0a0000', 'hex')), 'png');
  assert.equal(imageType(Buffer.from('RIFF1234WEBPVP8 ')), 'webp');
  assert.equal(imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')), '');
  assert.equal(imageType(Buffer.from('<!DOCTYPE html>')), '');
});

test('picks the best logo first', () => {
  const html = `<link rel="icon" sizes="16x16" href="/16.png"><link href='/touch.png' rel='apple-touch-icon'>
    <link rel="icon" sizes="64x64" href="/64.png?a=1&amp;b=2"><link rel="stylesheet" href="/x.css">`;
  assert.deepEqual(findIcons(html, 'https://a.com/'), [
    'https://a.com/64.png?a=1&b=2', 'https://a.com/touch.png', 'https://a.com/16.png', 'https://a.com/favicon.ico',
  ]);
});

// Finds saved links that no longer work: npm run check-links
//
// The "Check links" GitHub Action runs this weekly and reports in an issue.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { get, savedLinks } from './add-link.mjs';

/** Only a missing page or website counts as broken. Many sites refuse robots or have a bad day. */
export function verdict(error) {
  if (!error) return 'ok';
  if (error.status === 404 || error.status === 410) return 'broken';
  return (error.cause?.code ?? error.code) === 'ENOTFOUND' ? 'broken' : 'unsure';
}

async function check({ slug, url }, pause = 5000) {
  let error;
  for (const attempt of [1, 2]) {
    try {
      const res = await get(url, { accept: 'text/html,*/*;q=0.5' });
      await res.body?.cancel();
      return { slug, url, result: 'ok' };
    } catch (e) { error = e; }
    if (attempt === 1) await new Promise((done) => setTimeout(done, pause));
  }
  const missing = (error.cause?.code ?? error.code) === 'ENOTFOUND';
  return { slug, url, result: verdict(error), reason: missing ? 'the website no longer exists' : error.cause?.code ?? error.message };
}

export function report(broken) {
  const lines = broken.map(({ slug, url, reason }) =>
    `- [${slug}](https://minjarul1.github.io/nexus/findings/${slug}/): ${reason}. Saved link: \`${url.replace(/\`/g, '%60')}\``);
  return `These saved links did not work when checked:\n\n${lines.join('\n')}\n\nOpen each one to edit or delete it. This issue is updated every week and closes itself when nothing is broken.\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = [];
  for (const saved of savedLinks()) {
    const r = await check(saved);
    results.push(r);
    console.log(`${r.result.padEnd(6)} ${r.slug}${r.reason ? ` (${r.reason})` : ''}`);
  }
  const broken = results.filter((r) => r.result === 'broken');
  console.log(`${results.length} checked, ${broken.length} broken`);
  // The file is empty when every link works.
  if (process.argv[2]) writeFileSync(process.argv[2], broken.length ? report(broken) : '');
}

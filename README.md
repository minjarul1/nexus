# Nexus

My personal bookmarks: paste a link, get a searchable entry.

Live site: https://minjarul1.github.io/nexus/

## Saving a link

**From the site:** open [Add a link](https://minjarul1.github.io/nexus/quick-add/), paste the link and press Save. GitHub opens with everything filled in; press its Create button.

**From GitHub (also works in the mobile app):** open a new issue in this repo and paste the link as the title. Anything in the description becomes your note. These lines are optional:

```
category: Learning
tags: php, beginners
important
```

**From your phone:** on Android, install the site from Chrome's menu (Add to Home screen, then Install). Nexus then appears when you tap Share on any page. The [Add a link](https://minjarul1.github.io/nexus/quick-add/) page also explains how to set this up on iPhone.

**From a computer with this repo:** `npm run add -- https://example.com "my note"`, then commit and push.

Except from a computer, the "Save link" workflow reads the website, writes a file in `content/findings/`, publishes the site and closes the issue. It only accepts issues opened by the repo owner. A link that is already saved is not added twice.

Some websites block automated visits. The link is still saved, but with fewer details.

The website's logo is saved too, in `public/logos/`. Websites without a usable one get a letter instead. To fetch missing logos for older links, run `npm run logos`.

## Finding a link

The home page searches titles, descriptions, tags, websites and notes as you type. Matching words are highlighted. Press `/` to jump to the search box.

## Editing or deleting

Use "Edit or delete on GitHub" at the bottom of any bookmark. Each one is a Markdown file:

```yaml
---
title: "Excalidraw"
description: "Virtual whiteboard for sketching diagrams"
url: "https://excalidraw.com/"
category: "Tools"
tags: ["whiteboard"]
date: "2026-12-10"
importance: "normal"   # or "high"
---

My note about it.
```

This repo is public, so everything saved here is public too.

## Broken links

Every Monday the "Check links" workflow visits each saved link. If a page or website is gone, it opens an issue called "Broken links", and closes it once everything works. Sites that only block robots or are briefly down are not reported. Run it any time from the Actions tab, or with `npm run check-links`.

## Security

- Every page has a Content-Security-Policy: scripts, styles and fonts only come from this site. Saved bookmarks may show a preview picture from the saved website.
- Only issues opened by the repo owner can save a link. Text read from websites is treated as untrusted, and links to private network addresses are not read.
- GitHub Actions are pinned to exact commits, and only the deploy job can publish the site. Dependabot proposes updates monthly.

## Development

Needs Node 22.23.4 or newer.

```bash
npm install
npm run dev      # local site
npm test         # tests for the link reader
npm run build
```

Built with Astro and Tailwind CSS. Pushing to `master` publishes to GitHub Pages.

## License

MIT

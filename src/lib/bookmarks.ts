import { existsSync, readdirSync } from 'node:fs';

// Every Markdown file in content/findings and content/websites is a bookmark.
export interface Bookmark {
  slug: string;
  /** Path inside the repo, for the edit link. */
  file: string;
  title: string;
  description: string;
  url: string;
  domain: string;
  /** Path of the saved logo, or '' when the website has none we can use. */
  logo: string;
  category: string;
  platform: string;
  tags: string[];
  date: string;
  important: boolean;
  author: string;
  image: string;
  highlights: string[];
  searchText: string;
  Content: any;
}

export const REPO = 'https://github.com/minjarul1/nexus';

/** Prefix an internal path with the site's base (/nexus). */
export const link = (path = '') => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${path}`;

// Logos are saved by scripts/add-link.mjs as <domain>.<type>.
const logos = new Map((existsSync('public/logos') ? readdirSync('public/logos') : [])
  .map((file) => [file.replace(/\.[a-z]+$/, ''), link(`logos/${file}`)]));

const files = import.meta.glob<any>(['/content/findings/*.md', '/content/websites/*.md'], { eager: true });

const isoDate = (value: unknown) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '');

/** Frontmatter is hand-editable, so only let web addresses reach href and src. */
const webUrl = (value: unknown, allowed = /^https?:\/\//i) => (allowed.test(String(value ?? '')) ? String(value) : '');

const bookmarks: Bookmark[] = Object.entries(files).map(([path, file]) => {
  const f = file.frontmatter;
  const url = webUrl(f.url);
  const domain = url ? new URL(url).hostname.replace(/^www\./, '') : '';
  const b = {
    slug: path.split('/').pop()!.replace(/\.md$/, ''),
    file: path.slice(1),
    title: f.title,
    description: f.description ?? '',
    url,
    domain,
    logo: logos.get(domain) ?? '',
    category: f.category ?? 'Tools',
    platform: f.platform ?? '',
    tags: (f.tags ?? []).map(String),
    date: isoDate(f.date),
    important: f.importance === 'high',
    author: f.author ?? '',
    image: webUrl(f.image, /^https:\/\//i),
    highlights: f.highlights ?? [],
    Content: file.Content,
  };
  const searchText = [
    b.title, b.description, b.url, b.category, b.platform, b.author,
    ...b.tags, ...b.highlights, file.rawContent(),
  ].join(' ').toLowerCase().replace(/\s+/g, ' ');
  return { ...b, searchText };
});

bookmarks.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));

export const getBookmarks = () => bookmarks;

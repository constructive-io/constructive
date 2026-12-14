import { randomBytes } from 'node:crypto';

const LABEL_MAX = 63;
const SLUG_MAX = LABEL_MAX - 5;

export function slugifySiteName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= SLUG_MAX) return slug || 'site';
  const boundary = slug.slice(0, SLUG_MAX + 1).lastIndexOf('-');
  return slug.slice(0, boundary > 0 ? boundary : SLUG_MAX);
}

export function makeSiteName(projectName: string, suffix?: string): string {
  const tail = suffix ?? randomBytes(2).toString('hex');
  return `${slugifySiteName(projectName)}-${tail}`;
}

export function siteUrlFor(apiEndpoint: string, hostname: string): string {
  const url = new URL(apiEndpoint);
  url.hostname = hostname;
  return url.origin;
}

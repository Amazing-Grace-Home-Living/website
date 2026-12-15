import { join, normalize, relative, sep } from 'node:path';

const sourcePrefixes = ['manage/', 'vacancies/', 'assets/', 'src/', 'listings/', 'faq/', 'privacy/'];

function inside(base, candidate) {
  const fromBase = relative(base, candidate);
  return Boolean(fromBase) && !fromBase.startsWith('..') && !fromBase.split(sep).includes('..');
}

export function previewCandidates(urlPath, distRoot, sourceRoot) {
  let decoded = '/';
  try {
    decoded = decodeURIComponent(String(urlPath || '/').split('?')[0]);
  } catch {
    return [];
  }
  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+|\/+$/g, '');
  if (!relativePath || relativePath.split('/').some(part => !part || part.startsWith('.'))) return [];
  const files = [];
  const built = normalize(join(distRoot, relativePath));
  if (inside(distRoot, built)) files.push(built);
  const publicSource = relativePath === 'index.html' || sourcePrefixes.some(prefix => relativePath === prefix.slice(0, -1) || relativePath.startsWith(prefix));
  if (publicSource) {
    const live = normalize(join(sourceRoot, relativePath));
    if (inside(sourceRoot, live)) files.push(live);
  }
  return files;
}

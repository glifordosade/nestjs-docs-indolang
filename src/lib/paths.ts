const IS_DEV = import.meta.env.DEV;

function getPrefix(currentPath: string): string {
  const clean = currentPath.replace(/^\/+|\/+$/g, '');
  if (!clean) return '.';
  const depth = clean.split('/').length;
  return Array(depth).fill('..').join('/');
}

export function toRelativeAsset(assetPath: string, currentPath: string): string {
  if (IS_DEV || !assetPath.startsWith('/')) {
    return assetPath;
  }
  return `${getPrefix(currentPath)}${assetPath}`;
}

export function toRelativeUrl(targetPath: string, currentPath: string): string {
  if (
    IS_DEV ||
    !targetPath ||
    targetPath.startsWith('#') ||
    /^(https?:)?\/\//i.test(targetPath) ||
    targetPath.startsWith('mailto:')
  ) {
    return targetPath;
  }

  const hashIdx = targetPath.indexOf('#');
  const rawPathname = hashIdx >= 0 ? targetPath.slice(0, hashIdx) : targetPath;
  const hash = hashIdx >= 0 ? targetPath.slice(hashIdx) : '';

  const normalized = rawPathname.startsWith('/') ? rawPathname : `/${rawPathname}`;
  const clean = normalized.replace(/^\/+|\/+$/g, '');
  const prefix = getPrefix(currentPath);

  if (!clean) {
    return `${prefix}/index.html${hash}`;
  }
  return `${prefix}/${clean}/index.html${hash}`;
}

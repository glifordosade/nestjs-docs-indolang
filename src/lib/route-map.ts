import fs from 'node:fs';
import path from 'node:path';
import { flattenNavItems } from '../data/nav-items';

const CONTENT_DIR = path.resolve(process.cwd(), 'content');

const ROUTE_TO_FILE_OVERRIDES: Record<string, string> = {
  '/': 'introduction.md',
  '/providers': 'components.md',
  '/middleware': 'middlewares.md',
  '/standalone-applications': 'application-context.md',
  '/migration-guide': 'migration.md',
  '/fundamentals/custom-providers': 'fundamentals/dependency-injection.md',
  '/fundamentals/async-providers': 'fundamentals/async-components.md',
  '/fundamentals/injection-scopes': 'fundamentals/provider-scopes.md',
  '/fundamentals/module-ref': 'fundamentals/module-reference.md',
  '/fundamentals/testing': 'fundamentals/unit-testing.md',
  '/data/mongodb': 'data/mongo.md',
  '/http/session': 'http/sessions.md',
  '/graphql/resolvers': 'graphql/resolvers-map.md',
  '/graphql/generating-sdl': 'graphql/schema-generator.md',
  '/graphql/other-features': 'graphql/extensions.md',
  '/cli/monorepo': 'cli/workspaces.md',
  '/faq/common-errors': 'faq/errors.md',
  '/devtools/ci-cd-integration': 'devtools/ci-cd.md',
  '/discover/companies': 'discover/who-uses.md',
  '/security/encryption-and-hashing': 'security/encryption-hashing.md',
};

export interface DocRouteEntry {
  slug: string;
  routePath: string;
  title: string;
  section?: string;
  contentFile: string;
}

export function resolveContentFile(routePath: string): string {
  const override = ROUTE_TO_FILE_OVERRIDES[routePath];
  if (override) {
    return path.join(CONTENT_DIR, override);
  }
  const clean = routePath.replace(/^\/+/, '');
  return path.join(CONTENT_DIR, `${clean}.md`);
}

export function getAllDocRoutes(): DocRouteEntry[] {
  const pages = flattenNavItems();
  const entries: DocRouteEntry[] = [];

  for (const page of pages) {
    const contentFile = resolveContentFile(page.path);
    if (!fs.existsSync(contentFile)) {
      throw new Error(
        `Missing markdown file for route "${page.path}": expected ${contentFile}`,
      );
    }
    const slug = page.path === '/' ? '' : page.path.replace(/^\/+/, '');
    entries.push({
      slug,
      routePath: page.path,
      title: page.title,
      section: page.section,
      contentFile,
    });
  }

  return entries;
}

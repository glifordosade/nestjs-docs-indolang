import fs from 'node:fs';
import { Marked, Renderer, type Tokens } from 'marked';
import Prism from 'prismjs';
import { toRelativeAsset, toRelativeUrl } from './paths';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-graphql';
import 'prismjs/components/prism-docker';
import 'prismjs/components/prism-markup';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-scss';
import 'prismjs/components/prism-diff';

export interface TocHeading {
  id: string;
  text: string;
  depth: number;
}

export interface RenderedDoc {
  html: string;
  headings: TocHeading[];
  rawMarkdown: string;
}

class Slugger {
  private seen: Record<string, number> = Object.create(null);

  slug(value: string): string {
    const originalSlug = value
      .toLowerCase()
      .trim()
      .replace(/<[!/a-z].*?>/gi, '')
      .replace(
        /[\u2000-\u206F\u2E00-\u2E7F\\'!"#$%&()*+,./:;<=>?@[\]^`{|}~]/g,
        '',
      )
      .replace(/\s/g, '-');

    let slug = originalSlug;
    let occurrence = 0;
    if (slug in this.seen) {
      occurrence = this.seen[originalSlug];
      do {
        occurrence++;
        slug = `${originalSlug}-${occurrence}`;
      } while (slug in this.seen);
    }
    this.seen[originalSlug] = occurrence;
    this.seen[slug] = 0;
    return slug;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFilename(baseName: string, isJs: boolean): string {
  if (/\.(json|ya?ml|sql|graphql|gql|lua|env|sh|html|css|md|prisma|tsx|jsx)$/i.test(baseName)) {
    return baseName;
  }
  return `${baseName}.${isJs ? 'js' : 'ts'}`;
}

function highlightCode(code: string, lang?: string): string {
  const normalizedLang = (lang || '').toLowerCase();
  const prismLangMap: Record<string, string> = {
    ts: 'typescript',
    js: 'javascript',
    sh: 'bash',
    shell: 'bash',
    yml: 'yaml',
    html: 'markup',
  };
  const targetLang = prismLangMap[normalizedLang] || normalizedLang;
  const grammar = targetLang ? Prism.languages[targetLang] : undefined;

  if (grammar) {
    return Prism.highlight(code, grammar, targetLang);
  }
  return escapeHtml(code);
}

function renderSimpleCodeBlock(code: string, lang?: string, extraClass = ''): string {
  const cls = lang ? `language-${lang}` : '';
  const preClass = extraClass ? ` class="${extraClass}"` : '';
  const highlighted = highlightCode(code, lang);
  return `<pre${preClass}><code class="${cls}">\n${highlighted}</code></pre>`;
}

const COPY_BUTTON_HTML = `<button type="button" class="clipboard" aria-label="Copy code" title="Copy code"><span class="material-icons" aria-hidden="true">content_copy</span></button>`;

function stripPromotionalBanners(markdown: string): string {
  return markdown.replace(/<app-banner-[a-z0-9-]+[^>]*>\s*<\/app-banner-[a-z0-9-]+>/gi, '');
}

export function renderNestMarkdown(filePath: string, currentPath = '/'): RenderedDoc {
  const rawMarkdown = fs.readFileSync(filePath, 'utf-8');
  const cleanedMarkdown = stripPromotionalBanners(rawMarkdown);
  const headings: TocHeading[] = [];
  const slugger = new Slugger();

  const renderer = new Renderer();
  const originalBlockquote = renderer.blockquote;
  const originalLink = renderer.link;
  const originalTable = renderer.table;

  renderer.blockquote = function (token: Tokens.Blockquote) {
    let text = originalBlockquote.call(this, token);
    text = text.replace('<p>', '').replace('</p>', '');
    const strongIdx = text.indexOf('<strong>');
    if (strongIdx >= 0) {
      const prefix = text.slice('<blockquote>'.length, strongIdx).trim();
      const body = text.slice(strongIdx);
      return `<blockquote class="${prefix}">${body}`;
    }
    return text;
  };

  renderer.heading = function (token: Tokens.Heading) {
    const text = this.parser.parseInline(token.tokens);
    const id = slugger.slug(token.text);

    if (token.depth === 3 || token.depth === 4) {
      const plainText = token.text.replace(/<[^>]+>/g, '').trim();
      headings.push({ id, text: plainText, depth: token.depth });
    }

    if (token.depth !== 4 && token.depth !== 5) {
      return `<h${token.depth} id="${id}">${text}</h${token.depth}>\n`;
    }
    return `<h${token.depth} id="${id}"><span>${text}</span><a class="anchor-link" href="#${id}" aria-label="Link to ${escapeHtml(token.text)}">#</a></h${token.depth}>\n`;
  };

  renderer.link = function (rawToken: Tokens.Link) {
    const token: Tokens.Link = {
      ...rawToken,
      href: rawToken.href.replace(/&(?!(?:[a-zA-Z]+|#\d+|#x[\da-fA-F]+);)/g, '&amp;'),
    };
    const isExternal = /^(https?:)?\/\//i.test(token.href);
    if (!isExternal && !token.href.startsWith('mailto:') && !token.href.startsWith('#')) {
      token.href = toRelativeUrl(token.href, currentPath);
    }
    const baseLink = originalLink.call(this, token);
    if (isExternal) {
      return baseLink.replace('<a ', `<a rel="nofollow" target="_blank" `);
    }
    return baseLink;
  };

  renderer.table = function (token: Tokens.Table) {
    const output = originalTable.call(this, token);
    if (output.includes('<th></th>')) {
      return output.replace(/<thead>[\s\S]*?<\/thead>/, '<thead>\n</thead>');
    }
    return output;
  };

  renderer.code = (token: Tokens.Code) => {
    const rawCode = token.text;
    const language = token.lang || '';

    const filenameKey = '@@filename';
    const filenameIndex = rawCode.indexOf(filenameKey);

    let filename = '';
    let codeBody = rawCode;
    let hasFilenameHeader = false;

    if (filenameIndex >= 0) {
      hasFilenameHeader = true;
      const startIndex = filenameIndex + filenameKey.length;
      const endIndex = rawCode.indexOf(')', startIndex);
      filename = rawCode.slice(startIndex + 1, endIndex).trim();
      codeBody = rawCode.slice(endIndex + 1).trim();
    }

    const switchKey = '@@switch';
    const switchIndex = codeBody.indexOf(switchKey);

    let codeContentHtml = '';
    let hasSwitcher = false;

    if (switchIndex >= 0) {
      hasSwitcher = true;
      const tsCode = codeBody.slice(0, switchIndex).trim();
      const jsCode = codeBody.slice(switchIndex + switchKey.length).trim();
      codeContentHtml =
        renderSimpleCodeBlock(tsCode, 'typescript', 'code-ts') +
        renderSimpleCodeBlock(jsCode, 'javascript', 'code-js hide');
    } else {
      codeContentHtml = renderSimpleCodeBlock(codeBody, language);
    }

    if (hasFilenameHeader) {
      const tsName = filename ? formatFilename(filename, false) : '';
      const jsName = filename ? formatFilename(filename, true) : '';
      const filenameSpan = filename
        ? `<span class="filename-text" data-ts-name="${escapeHtml(tsName)}" data-js-name="${escapeHtml(jsName)}">${escapeHtml(tsName)}</span>`
        : '';

      const tabsHtml = hasSwitcher
        ? `<div class="tabs-wrapper"><span class="tab" data-lang="js">JS</span><span class="tab active" data-lang="ts">TS</span></div>`
        : '';

      return `<div class="code-block with-heading">${COPY_BUTTON_HTML}<span class="filename">${filenameSpan}${tabsHtml}</span>${codeContentHtml}</div>`;
    }

    if (language === 'typescript' || language === 'ts') {
      return `<div class="code-block">${COPY_BUTTON_HTML}${codeContentHtml}</div>`;
    }

    return codeContentHtml;
  };

  const marked = new Marked({ renderer });
  let html = marked.parse(cleanedMarkdown) as string;

  // Rewrite inline HTML <img src="/assets/..."> and <a href="..."> in markdown
  html = html.replace(
    /(<img\b[^>]*\bsrc=["'])(\/assets\/[^"']+)(["'])/gi,
    (_m, pre, src, post) => `${pre}${toRelativeAsset(src, currentPath)}${post}`,
  );
  html = html.replace(
    /(<a\b[^>]*\bhref=["'])([^"']+)(["'])/gi,
    (_m, pre, href, post) => `${pre}${toRelativeUrl(href, currentPath)}${post}`,
  );

  return {
    html,
    headings,
    rawMarkdown: cleanedMarkdown,
  };
}

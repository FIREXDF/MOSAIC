declare const marked: { parse(markdown: string): string };

const NEWS_SITE = 'https://compagesworks.github.io/';

type NewsKind = 'blog' | 'changelog';

interface NewsEntry {
  slug: string;
  title: string;
  summary?: string;
  date?: string;
  cover?: string;
  tags?: string[];
}

const NEWS_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'a',
  'img',
  'video',
  'source',
  'strong',
  'em',
  'b',
  'code',
  'pre',
  'blockquote',
  'hr',
  'br',
  'i',
  'span',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'del',
  'kbd',
]);
const NEWS_ATTRS = new Set([
  'href',
  'src',
  'alt',
  'title',
  'class',
  'controls',
  'autoplay',
  'loop',
  'muted',
  'playsinline',
  'poster',
  'type',
]);

class NewsManager {
  kind: NewsKind = 'blog';
  lists: Partial<Record<NewsKind, NewsEntry[]>> = {};

  t(key: string) {
    return window.i18n?.t?.(`news.${key}`) || key;
  }

  get content() {
    return document.querySelector<HTMLElement>('#news-content')!;
  }

  initialize() {
    document.querySelector<HTMLElement>('.news-switch')!.onchange = (e) => {
      this.kind = (e.target as HTMLInputElement).value as NewsKind;
      void this.showList();
    };
    this.content.onclick = (e) => this.handleClick(e);
    this.content.onkeydown = (e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).dataset.newsSlug) {
        this.handleClick(e as unknown as MouseEvent);
      }
    };
    if (!this.content.childElementCount) void this.showList();
  }

  siteUrl(path: string) {
    return new URL(path, NEWS_SITE).href;
  }

  async fetchText(path: string) {
    const response = await fetch(this.siteUrl(path), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  }

  async loadList(kind: NewsKind): Promise<NewsEntry[]> {
    if (kind === 'blog') {
      const text = await this.fetchText('projects/blog.js');
      const match = text.match(
        /projects\["mosaic"\]\.blog = ([\s\S]*?);\s*(?=projects\[|$)/,
      );
      return match ? JSON.parse(match[1]) : [];
    }
    return parseNewsChangelog(await this.fetchText('projects/projects.js'));
  }

  async showList() {
    const kind = this.kind;
    if (!this.lists[kind]) {
      this.content.innerHTML = `<div class="social-loading"><i class="bi bi-hourglass-split"></i><p>${escapeHtml(this.t('loading'))}</p></div>`;
      try {
        this.lists[kind] = await this.loadList(kind);
      } catch {
        if (kind === this.kind) this.showError();
        return;
      }
      if (kind !== this.kind) return;
    }
    const entries = this.lists[kind]!;
    this.content.innerHTML = entries.length
      ? `<div class="social-gamebanana-grid">${entries.map((entry) => this.renderCard(entry)).join('')}</div>`
      : `<div class="social-empty-state"><i class="bi bi-inbox"></i><p>${escapeHtml(this.t('empty'))}</p></div>`;
  }

  showError() {
    this.content.innerHTML = `<div class="social-error-state"><i class="bi bi-wifi-off"></i><p>${escapeHtml(this.t('error'))}</p><button class="social-gamebanana-external-btn" data-news-action="retry"><i class="bi bi-arrow-clockwise"></i><span>${escapeHtml(this.t('retry'))}</span></button></div>`;
  }

  entryDate(entry: NewsEntry) {
    if (!entry.date) return entry.summary || '';
    return new Date(`${entry.date}T00:00:00`).toLocaleDateString(
      window.i18n?.currentLocale || undefined,
      { year: 'numeric', month: 'long', day: 'numeric' },
    );
  }

  renderCard(entry: NewsEntry) {
    const title = escapeHtml(entry.title);
    const image = entry.cover
      ? `<div class="social-gamebanana-preview-media"><img src="${escapeHtml(this.siteUrl(entry.cover))}" alt="" class="social-gamebanana-card-image"></div>`
      : '<div class="social-gamebanana-card-image social-gamebanana-image-placeholder"><i class="bi bi-journal-text"></i></div>';
    return `
      <article class="social-gamebanana-card" data-news-slug="${escapeHtml(entry.slug)}" tabindex="0">
        ${image}
        <div class="social-gamebanana-card-body">
          <p class="social-gamebanana-card-category">${escapeHtml((entry.tags || []).join(' · '))}</p>
          <h3 class="social-gamebanana-card-title">${title}</h3>
          <p class="social-gamebanana-card-creator">${escapeHtml(this.entryDate(entry))}</p>
          ${entry.date && entry.summary ? `<p class="news-card-summary">${escapeHtml(entry.summary)}</p>` : ''}
        </div>
      </article>`;
  }

  postPath(kind: NewsKind, slug: string) {
    return `projects/mosaic/${kind}/${slug}.md`;
  }

  postPageUrl(kind: NewsKind, slug: string) {
    return this.siteUrl(
      `project.html?p=mosaic&${kind === 'blog' ? 'news' : 'changelog'}&post=${encodeURIComponent(slug)}`,
    );
  }

  async showPost(entry: NewsEntry) {
    const kind = this.kind;
    const toolbar = `
      <div class="social-gamebanana-detail-toolbar">
        <button class="social-back-button" data-news-action="back"><i class="bi bi-arrow-left"></i> ${escapeHtml(this.t('back'))}</button>
        <button class="social-gamebanana-external-btn" data-news-url="${escapeHtml(this.postPageUrl(kind, entry.slug))}"><i class="bi bi-box-arrow-up-right"></i><span>${escapeHtml(this.t('openSite'))}</span></button>
      </div>`;
    this.content.innerHTML = `<div class="social-gamebanana-detail-page">${toolbar}<div class="social-loading"><i class="bi bi-hourglass-split"></i></div></div>`;
    this.content.closest('.social-main-content')!.scrollTop = 0;
    let markdown: string;
    try {
      markdown = await this.fetchText(this.postPath(kind, entry.slug));
    } catch {
      if (kind === this.kind) this.showError();
      return;
    }
    if (kind !== this.kind) return;
    const article = document.createElement('div');
    article.className = 'news-article';
    article.append(
      sanitizeNewsHtml(
        marked.parse(markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')),
      ),
    );
    if (kind === 'changelog') groupNewsSections(article);
    const page = this.content.querySelector('.social-gamebanana-detail-page')!;
    page.querySelector('.social-loading')!.remove();
    if (entry.cover) {
      page.insertAdjacentHTML(
        'beforeend',
        `<img class="news-cover" src="${escapeHtml(this.siteUrl(entry.cover))}" alt="">`,
      );
    }
    page.append(article);
  }

  handleClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    const link = target.closest<HTMLElement>('a[href], [data-news-url]');
    if (link) {
      e.preventDefault();
      const url = link.getAttribute('href') || link.dataset.newsUrl!;
      if (url.startsWith('https://')) window.electronAPI.openUrl(url);
      return;
    }
    const action =
      target.closest<HTMLElement>('[data-news-action]')?.dataset.newsAction;
    if (action === 'back') return void this.showList();
    if (action === 'retry') return void this.showList();
    const card = target.closest<HTMLElement>('[data-news-slug]');
    const entry = this.lists[this.kind]?.find(
      (item) => item.slug === card?.dataset.newsSlug,
    );
    if (entry) void this.showPost(entry);
  }
}

function parseNewsChangelog(source: string): NewsEntry[] {
  const start = source.indexOf('changelog: [', source.indexOf('mosaic: {'));
  if (start < 0) return [];
  let depth = 0;
  let end = start;
  for (let i = source.indexOf('[', start); i < source.length; i++) {
    if (source[i] === '[') depth++;
    if (source[i] === ']' && --depth === 0) {
      end = i;
      break;
    }
  }
  const block = source.slice(start, end);
  return [...block.matchAll(/\{([^{}]*)\}/g)]
    .map(([, body]) => {
      const entry: Record<string, unknown> = {};
      for (const [, key, value] of body.matchAll(
        /(\w+):\s*'((?:[^'\\]|\\.)*)'/g,
      )) {
        entry[key] = value.replace(/\\(.)/g, '$1');
      }
      const tags = body.match(/tags:\s*\[([^\]]*)\]/);
      entry.tags = tags
        ? [...tags[1].matchAll(/'([^']*)'/g)].map((m) => m[1])
        : [];
      return entry as unknown as NewsEntry;
    })
    .filter((entry) => entry.slug && entry.title);
}

function sanitizeNewsHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const el of [...doc.body.querySelectorAll('*')]) {
    const tag = el.tagName.toLowerCase();
    if (!NEWS_TAGS.has(tag)) {
      el.replaceWith(
        ...(tag === 'script' || tag === 'style' ? [] : el.childNodes),
      );
      continue;
    }
    for (const attr of [...el.attributes]) {
      if (!NEWS_ATTRS.has(attr.name)) el.removeAttribute(attr.name);
    }
    for (const name of ['href', 'src', 'poster']) {
      const value = el.getAttribute(name);
      if (value === null) continue;
      const url = new URL(value, NEWS_SITE);
      if (url.protocol === 'https:') el.setAttribute(name, url.href);
      else el.removeAttribute(name);
    }
    const classes = [...el.classList];
    el.removeAttribute('class');
    if (tag === 'i')
      el.className = classes.filter((c) => c.startsWith('bi')).join(' ');
    if (tag === 'a' && classes.includes('button')) {
      el.className = 'social-gamebanana-external-btn';
    }
  }
  const fragment = document.createDocumentFragment();
  fragment.append(...doc.body.childNodes);
  return fragment;
}

function groupNewsSections(article: HTMLElement) {
  let section: HTMLElement | null = null;
  for (const el of [...article.children]) {
    if (el.tagName === 'H2') {
      section = document.createElement('section');
      section.className = 'news-section';
      el.before(section);
    }
    section?.append(el);
  }
}

window.newsManager = new NewsManager();

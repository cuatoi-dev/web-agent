import { LitElement, customElement, property } from 'lit-element';
import { html } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html';
import { ifDefined } from 'lit-html/directives/if-defined';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { IndexEntry } from './types';
import { slugifyHeading } from '../../scripts/slug.mjs';
import { applyTheme } from '@cuatoi/web-agent-lit/themes';

applyTheme(document.documentElement, 'wa2-light');

const DEFAULT_CAT = 'guides';
const DEFAULT_SLUG = 'index';

function stripFrontmatter(text: string): string {
  // Remove a leading YAML frontmatter block (--- ... ---) so it is never
  // rendered as visible body text.
  const m = text.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/);
  return m ? text.slice(m[0].length) : text;
}

function sanitizeMd(text: string): string {
  try {
    const raw = marked.parse(stripFrontmatter(text)) as string;
    return DOMPurify.sanitize(raw, {
      ADD_TAGS: ['dialog', 'menu'],
      ADD_ATTR: ['data-ui', 'open', 'target'],
      FORBID_TAGS: ['script', 'style'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick'],
    });
  } catch {
    return text;
  }
}

const HEADER_GAP_PX = 8;

function enhanceArticleHtml(html: string, folder: string, slug: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;

  const usedIds = new Set<string>();
  for (const el of Array.from(template.content.querySelectorAll('[id]'))) {
    if (!/^H[1-6]$/.test(el.tagName)) usedIds.add((el as HTMLElement).id);
  }
  for (const heading of Array.from(template.content.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))) {
    const base = slugifyHeading(heading.textContent ?? '');
    let id = base;
    let n = 0;
    while (usedIds.has(id)) {
      n += 1;
      id = `${base}-${n}`;
    }
    usedIds.add(id);
    heading.id = id;
  }

  const route = `#/${folder}/${slug}`;
  for (const link of Array.from(template.content.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const href = link.getAttribute('href') ?? '';
    if (href.startsWith('#') && !href.startsWith('#/')) {
      link.setAttribute('href', `${route}${href}`);
    }
  }

  return template.innerHTML;
}

function getIconForSlug(slug: string): string {
  const icons: Record<string, string> = {
    'index': 'home',
    'registry': 'extension',
    'lit3-registry': 'bolt',
    'lit-html-binding': 'electrical_services',
    'architecture': 'schema',
    'tools': 'build',
    'embedding': 'code',
    'theming': 'palette',
    'troubleshooting': 'bug_report',
    'usage': 'play_arrow',
    'showcase': 'widgets',
  };
  return icons[slug] || 'article';
}

@customElement('docs-app')
export class DocsApp extends LitElement {
  @property({ type: Array }) private _index: IndexEntry[] = [];
  @property({ type: String }) private _activeCategory = '';
  @property({ type: String }) private _activeSlug = '';
  @property({ type: String }) private _contentHtml = '';
  @property({ type: Boolean }) private _loading = false;
  @property({ type: String }) private _error = '';
  private _boundOnRoute = () => this._onRoute();
  private _routeSeq = 0;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('hashchange', this._boundOnRoute);
    this._drawerTrigger()?.addEventListener('click', this._boundOpenDrawer);
    if (this._index.length === 0) {
      void this._fetchIndex();
    } else {
      this._onRoute();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.documentElement.style.scrollbarGutter = '';
    window.removeEventListener('hashchange', this._boundOnRoute);
    this._drawerTrigger()?.removeEventListener('click', this._boundOpenDrawer);
  }

  private async _fetchIndex() {
    try {
      const res = await fetch('md-index.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this._index = (await res.json()) as IndexEntry[];
    } catch {
      this._error = 'Failed to load index';
    }
    this._onRoute();
  }

  private _onRoute() {
    this._closeDrawerIfOpen();
    const seq = ++this._routeSeq;
    const hash = location.hash; // e.g. '#/guides/tools' or '#/guides/tools#section'
    const withoutHash = hash.startsWith('#') ? hash.slice(1) : hash;
    const sectionAt = withoutHash.indexOf('#');
    const route = sectionAt === -1 ? withoutHash : withoutHash.slice(0, sectionAt);
    const rawSection = sectionAt === -1 ? '' : withoutHash.slice(sectionAt + 1);
    let section: string;
    try {
      section = decodeURIComponent(rawSection);
    } catch {
      section = rawSection;
    }
    let cat = DEFAULT_CAT;
    let slug = DEFAULT_SLUG;

    if (route && route !== '/') {
      const stripped = route.startsWith('/') ? route.slice(1) : route;
      const parts = stripped.split('/');
      if (parts.length >= 2 && parts[0] && parts[1]) {
        const candidateCat = parts[0];
        const candidateSlug = parts[1];
        if (this._folders().includes(candidateCat)) {
          const exists = this._index.some(
            e => e.folder === candidateCat && e.slug === candidateSlug
          );
          if (!exists) {
            // Known category, unknown page. Report it instead of silently
            // falling back to the category's first page — and do not fetch, so
            // the browser console stays clean of an expected 404.
            this._loading = false;
            this._activeCategory = candidateCat;
            this._activeSlug = candidateSlug;
            this._contentHtml = '';
            this._error = `Content not found: ${candidateCat}/${candidateSlug}`;
            return;
          }
          cat = candidateCat;
          slug = candidateSlug;
        }
      } else if (parts.length === 1 && parts[0]) {
        // Single-segment: treat as category shortcut
        const candidateCat = parts[0];
        if (this._folders().includes(candidateCat)) {
          cat = candidateCat;
          slug = this._defaultSlugForCat(candidateCat);
        }
        // else fallback stays as default
      }
    } else {
      // Default: lowest-order Guides entry
      const first = this._firstInCat('guides');
      if (first) { cat = 'guides'; slug = first.slug; }
    }

    if (
      cat === this._activeCategory &&
      slug === this._activeSlug &&
      !this._loading &&
      !this._error
    ) {
      this._scrollToSection(section, `${cat}/${slug}`);
      return;
    }

    void this._loadContent(cat, slug, section, seq);
  }

  private _drawerTrigger(): HTMLButtonElement | null {
    return document.querySelector<HTMLButtonElement>('header button.responsive-nav-trigger');
  }

  private _drawerCloseButton(): HTMLButtonElement | null {
    return this.querySelector<HTMLButtonElement>('#sidebar .drawer-head button');
  }

  private _boundOpenDrawer = () => {
    this._openDrawer();
  };

  // The drawer is a native modal dialog: showModal() puts it in the top layer,
  // makes the page behind inert and closes it on Escape.
  private _openDrawer() {
    const dialog = this.querySelector<HTMLDialogElement>('#sidebar');
    if (!dialog || dialog.open) return;
    // The open drawer hides the page's scroll bar. Keep its space, so the page does not move.
    const root = document.documentElement;
    if (root.scrollHeight > root.clientHeight) root.style.scrollbarGutter = 'stable';
    dialog.showModal();
    this._drawerTrigger()?.setAttribute('aria-expanded', 'true');
    const active = dialog.querySelector<HTMLElement>('.nav-link.active');
    if (active) {
      active.scrollIntoView({ block: 'center' });
      active.focus({ preventScroll: true });
    } else {
      this._drawerCloseButton()?.focus();
    }
  }

  private _closeDrawer = () => {
    const dialog = this.querySelector<HTMLDialogElement>('#sidebar');
    if (dialog?.open) dialog.close();
  };

  private _closeDrawerIfOpen() {
    this._closeDrawer();
  }

  private _onDrawerClose = () => {
    document.documentElement.style.scrollbarGutter = '';
    const trigger = this._drawerTrigger();
    trigger?.setAttribute('aria-expanded', 'false');
    // A route change to a section moves focus to the heading in _scrollToSection.
    // Keep it there instead of pulling it back to the menu button.
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches('main.page-content article h1, main.page-content article h2, main.page-content article h3, main.page-content article h4, main.page-content article h5, main.page-content article h6')) {
      return;
    }
    trigger?.focus();
  };

  // A press on the dimmed page lands on the dialog element itself.
  private _onDrawerBackdropClick = (ev: MouseEvent) => {
    const dialog = ev.currentTarget as HTMLDialogElement;
    if (ev.target === dialog) dialog.close();
  };

  private _onDrawerNav = (ev: Event) => {
    const href = (ev.currentTarget as HTMLElement)?.getAttribute('href');
    if (href) location.hash = href;
    this._closeDrawer();
  };

  private _onContentClick = (ev: Event) => {
    const mouse = ev as MouseEvent;
    if (mouse.defaultPrevented || mouse.button !== 0 || mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey) return;
    const anchor = (ev.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.getAttribute('href') ?? '';
    if (!href.startsWith('#/')) return;
    if (new URL(anchor.href, location.href).hash === location.hash) {
      ev.preventDefault();
      this._onRoute();
    }
  };

  private _defaultSlugForCat(cat: string): string {
    const first = this._firstInCat(cat);
    return first ? first.slug : DEFAULT_SLUG;
  }

  private _firstInCat(folder: string): IndexEntry | undefined {
    return this._index
      .filter(e => e.folder === folder)
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))[0];
  }

  private _folders(): string[] {
    return [...new Set(this._index.map(e => e.folder))];       // nav order = index order
  }

  private _sections(): { category: string; folder: string; entries: IndexEntry[] }[] {
    const out: { category: string; folder: string; entries: IndexEntry[] }[] = [];
    for (const e of this._index) {                             // index is already sorted
      const last = out[out.length - 1];
      if (last && last.category === e.category) last.entries.push(e);
      else out.push({ category: e.category, folder: e.folder, entries: [e] });
    }
    return out;
  }

  private async _loadContent(cat: string, slug: string, section: string, seq: number) {
    this._loading = true;
    this._error = '';
    this._activeCategory = cat;
    this._activeSlug = slug;

    let html = '';
    let failed = false;
    try {
      const res = await fetch(`content/${cat}/${slug}.md`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      html = enhanceArticleHtml(sanitizeMd(text), cat, slug);
    } catch {
      failed = true;
    }

    if (seq !== this._routeSeq) return;

    if (failed) {
      this._error = `Content not found: ${cat}/${slug}`;
      this._contentHtml = '';
    } else {
      this._contentHtml = html;
    }
    this._loading = false;

    await this.updateComplete;
    if (seq !== this._routeSeq) return;

    if (failed) {
      window.scrollTo(0, 0);
      return;
    }
    this._scrollToSection(section, `${cat}/${slug}`);
  }

  private _scrollToSection(section: string, pageLabel: string) {
    if (!section) {
      window.scrollTo(0, 0);
      return;
    }
    const article = this.querySelector<HTMLElement>('main.page-content article');
    let target: HTMLElement | null = null;
    if (article) {
      for (const heading of Array.from(article.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))) {
        if (heading.id === section) {
          target = heading;
          break;
        }
      }
    }
    if (!target) {
      window.scrollTo(0, 0);
      console.warn(`[docs-site] Unknown section "${section}" on ${pageLabel}`);
      return;
    }
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    const header = document.querySelector<HTMLElement>('body > header');
    const headerHeight = header ? header.getBoundingClientRect().height : 0;
    const top = window.scrollY + target.getBoundingClientRect().top - headerHeight - HEADER_GAP_PX;
    window.scrollTo(0, Math.max(0, top));
  }

  // One list for both menus: the same groups, order, icons and current-page
  // mark. In the drawer every group starts open so all entries can be scrolled.
  private _renderNav(openAll: boolean, drawer: boolean) {
    return this._sections().map(s => s.folder === 'guides'
      ? html`
        <div class="nav-section-label">${s.category}</div>
        ${s.entries.map(e => this._renderNavLink(s.folder, e, drawer))}`
      : html`
        <details class="nav-details" ?open=${openAll || this._activeCategory === s.folder}>
          <summary class="nav-section-label nav-summary">${s.category}</summary>
          ${s.entries.map(e => this._renderNavLink(s.folder, e, drawer))}
        </details>`);
  }

  private _renderNavLink(folder: string, entry: IndexEntry, drawer: boolean) {
    const current = this._activeCategory === folder && this._activeSlug === entry.slug;
    return html`
      <a
        href="#/${folder}/${entry.slug}"
        class="nav-link${current ? ' active' : ''}"
        aria-current=${ifDefined(current ? 'page' : undefined)}
        @click=${drawer ? this._onDrawerNav : undefined}
      >
        <i>${folder === 'beercss' ? 'palette' : getIconForSlug(entry.slug)}</i>
        <span>${entry.title}</span>
      </a>`;
  }

  render() {
    return html`
      <!-- Side drawer: the same list as the side menu. -->
      <dialog
        id="sidebar"
        class="left drawer"
        aria-labelledby="drawer-title"
        @click=${this._onDrawerBackdropClick}
        @close=${this._onDrawerClose}
      >
        <header class="drawer-head">
          <h5 id="drawer-title" class="max">Navigation</h5>
          <button class="circle flat" type="button" aria-label="Close navigation" @click=${this._closeDrawer}>
            <i>close</i>
          </button>
        </header>
        <nav class="drawer-nav" aria-label="Documentation navigation">
          ${this._renderNav(true, true)}
        </nav>
      </dialog>

      <div class="content-wrapper">
        <nav class="side-nav" aria-label="Documentation navigation">
          ${this._renderNav(false, false)}
        </nav>
        <main class="page-content">
          ${this._loading
            ? html`<p class="secondary-text">Loading…</p>`
            : this._error
            ? html`<p class="error-text">${this._error}</p>`
            : html`<article data-cat="${this._activeCategory}" data-slug="${this._activeSlug}" @click=${this._onContentClick}>${unsafeHTML(this._contentHtml)}</article>`
          }
        </main>
      </div>
    `;
  }
}

'use client';

import {
  ArrowUpRight,
  Article,
  BookmarkSimple,
  Books,
  CaretDown,
  ChartLineUp,
  ClockCounterClockwise,
  Cube,
  EnvelopeSimple,
  GasPump,
  GraduationCap,
  Info,
  List,
  ListMagnifyingGlass,
  Newspaper,
  Wrench,
  X,
} from '@phosphor-icons/react/dist/ssr';
import type { Icon } from '@phosphor-icons/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AccountButton, MobileAccountPanel } from '@/components/account/AccountButton';
import { Logo } from '@/components/brand/Logo';
import { AddToBrowserButton } from '@/components/extension/AddToBrowser';
import { FloatingLanguageMenu, LanguageMenuRoom } from '@/components/i18n/LanguageMenu';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { HEADER_NAV, isNavMenu, MARKET_LINK, NEWS_LINKS, PRO_ON_SALE, type NavEntry, type NavLink } from '@/config/site';
import { useLocale, useTx } from '@/lib/i18n/client';
import { localizePath } from '@/lib/i18n/config';

/** 'Pricing' joins the nav only once Pro is on sale (no marketing before launch). */
const NAV: NavEntry[] = PRO_ON_SALE ? [...HEADER_NAV, { label: 'Pricing', href: '/pricing' }] : HEADER_NAV;

const ICONS: Record<string, Icon> = {
  '/tools': Wrench,
  '/batch': ListMagnifyingGlass,
  '/explorer': Cube,
  '/gas': GasPump,
  '/saved': BookmarkSimple,
  '/directory': Books,
  '/blockchain-guide': GraduationCap,
  '/blog': Article,
  '/changelog': ClockCounterClockwise,
  '/about': Info,
  '/contact': EnvelopeSimple,
};

const navItem =
  'flex h-10 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[15px] font-semibold text-fg/80 transition-colors hover:bg-ink-3 hover:text-fg min-[1800px]:px-3.5';
const menuPanel = 'absolute top-full z-50 mt-2 overflow-hidden rounded-xl border border-line-strong bg-ink-2 shadow-2xl shadow-black/50';
const menuItem = 'group flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-fg/80 hover:bg-ink-3 hover:text-fg';

/** `home` is the homepage in the page's language (`/` or `/de`); the homepage is active only on itself. */
function isActive(pathname: string, href: string, home = '/') {
  return href === home ? pathname === home : pathname.startsWith(href);
}

/** A header button that opens a panel; closes on outside click, Escape and when a link in it is followed. */
function Dropdown({ label, active, align = 'left', children }: { label: string; active?: boolean; align?: 'left' | 'right'; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
        className={`${navItem} ${active ? 'bg-ink-3 text-accent' : ''}`}
      >
        {label}
        <CaretDown aria-hidden weight="bold" className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className={`${menuPanel} ${align === 'right' ? 'right-0' : 'left-0'}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

function MenuLinks({ items, pathname, home, close }: { items: NavLink[]; pathname: string; home: string; close: () => void }) {
  const tx = useTx();
  return (
    <div className="w-64 py-1.5">
      {items.map((link) => {
        const ItemIcon = ICONS[link.href];
        return (
          <Link
            key={link.href}
            href={link.href}
            onClick={close}
            aria-current={isActive(pathname, link.href, home) ? 'page' : undefined}
            className={`${menuItem} aria-[current=page]:text-accent`}
          >
            {ItemIcon && <ItemIcon aria-hidden weight="duotone" className="size-5 shrink-0 text-accent" />}
            {tx(link.label)}
          </Link>
        );
      })}
    </div>
  );
}

/** Markets plus the crypto news sources, all off-site. */
function NewsMenu() {
  const tx = useTx();
  return (
    <Dropdown label={tx('News')} align="right">
      {(close) => (
        <div className="w-80">
          <a href={MARKET_LINK.href} target="_blank" rel="noopener noreferrer" onClick={close} className={`${menuItem} border-b border-line font-bold`}>
            <ChartLineUp aria-hidden weight="duotone" className="size-5 shrink-0 text-accent" />
            <span className="flex-1">
              {tx('Markets')} <span className="font-semibold text-faint">· {MARKET_LINK.label}</span>
            </span>
            <ArrowUpRight aria-hidden weight="bold" className="size-3.5 text-faint group-hover:text-accent" />
          </a>
          <p className="flex items-center gap-2 px-4 pb-1 pt-3 text-xs font-extrabold uppercase tracking-wide text-faint">
            <Newspaper aria-hidden weight="bold" className="size-4" /> {tx('Crypto news sources')}
          </p>
          <div className="max-h-80 overflow-y-auto pb-1">
            {NEWS_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={close}
                className="group flex items-center justify-between px-4 py-2 text-sm font-semibold text-fg/80 hover:bg-ink-3 hover:text-fg"
              >
                {link.label}
                <ArrowUpRight aria-hidden weight="bold" className="size-3.5 text-faint group-hover:text-accent" />
              </a>
            ))}
          </div>
        </div>
      )}
    </Dropdown>
  );
}

/**
 * True while the inline nav bar does not fit its row (long translated labels, the sign-in button, odd widths), so
 * the header falls back to the menu sheet instead of clipping. Remembers the width the bar needed, to bring it back
 * once the row is wide enough again.
 */
/** The row's items run past its content box (scrollWidth misses a shrink-0 item pushed past the padding, like the language-pill room). */
function overflows(nav: HTMLElement): boolean {
  if (nav.scrollWidth > nav.clientWidth + 1) return true;
  const right = nav.getBoundingClientRect().right - (parseFloat(getComputedStyle(nav).paddingRight) || 0);
  return [...nav.children].some((c) => c.getBoundingClientRect().right > right + 1);
}

function useBarOverflow(navRef: RefObject<HTMLElement | null>, barRef: RefObject<HTMLElement | null>) {
  const [cramped, setCramped] = useState(false);
  const needed = useRef(0);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    // ResizeObserver reports once on observe, so this also runs on first paint.
    const observer = new ResizeObserver(() => {
      if (cramped) {
        if (nav.clientWidth >= needed.current) setCramped(false);
      } else if (barRef.current?.offsetParent && overflows(nav)) {
        needed.current = nav.scrollWidth;
        setCramped(true);
      }
    });
    observer.observe(nav);
    if (barRef.current) observer.observe(barRef.current);
    return () => observer.disconnect();
  }, [cramped, navRef, barRef]);
  return cramped;
}

/** Full-width sticky navbar: a few links and dropdown groups. Below 1180px (xl on translated pages) it collapses into a sheet. */
export function SiteHeader() {
  const pathname = usePathname();
  const tx = useTx();
  const locale = useLocale();
  // Search (the homepage) and Pricing point at the page in the reader's language; every other page is English.
  const nav = NAV.map((e) => (isNavMenu(e) ? e : { ...e, href: localizePath(e.href, locale) }));
  const topLinks = nav.filter((e): e is NavLink => !isNavMenu(e));
  const menus = nav.filter(isNavMenu);
  const home = localizePath('/', locale);
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);
  const navRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // Translated nav labels run longer (German, Russian…), so translated pages keep the menu sheet up to 2xl and
  // show the extension button only on very wide screens. Literal class names, so Tailwind sees them.
  const english = locale === 'en';
  const cramped = useBarOverflow(navRef, barRef);
  // The grouped bar fits English from 1180px: the right edge keeps room for the floating language pill (LanguageMenuRoom).
  const bar = cramped ? '' : english ? 'min-[1180px]:flex' : 'xl:flex';
  const sheetOnly = cramped ? '' : english ? 'min-[1180px]:hidden' : 'xl:hidden';
  const extension = english ? 'xl:block' : '2xl:block';

  // Keep the page behind the open menu from scrolling, so the menu itself scrolls on short screens.
  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);

  return (
    <>
      {/* Language: a pill floating in the top-right corner, out of the nav (outside <header>: its backdrop blur would trap `fixed`). */}
      <FloatingLanguageMenu locale={locale} label={tx('Language')} className="top-[18px]" />
      <header className="sticky top-0 z-40 border-b border-line bg-ink/90 backdrop-blur-md">
      <nav ref={navRef} className="wrap flex h-[72px] items-center gap-4">
        <Link href={home} aria-label={tx('Web3Lens home')} onClick={close} className="shrink-0">
          <Logo />
        </Link>

        <div ref={barRef} className={`ml-auto hidden items-center gap-1 ${bar}`}>
          {nav.map((entry) =>
            isNavMenu(entry) ? (
              <Dropdown key={entry.label} label={tx(entry.label)} active={entry.items.some((l) => isActive(pathname, l.href, home))}>
                {(closeMenu) => <MenuLinks items={entry.items} pathname={pathname} home={home} close={closeMenu} />}
              </Dropdown>
            ) : (
              <Link
                key={entry.href}
                href={entry.href}
                aria-current={isActive(pathname, entry.href, home) ? 'page' : undefined}
                className={`${navItem} aria-[current=page]:bg-ink-3 aria-[current=page]:text-accent`}
              >
                {tx(entry.label)}
              </Link>
            ),
          )}
          <NewsMenu />
          <ThemeToggle />
          <AccountButton className="ml-2" />
          <span className={`ml-2 hidden ${extension}`}>
            <AddToBrowserButton size="sm" />
          </span>
        </div>

        <ThemeToggle className={`ml-auto ${sheetOnly}`} />
        <button
          type="button"
          aria-label={menuOpen ? tx('Close menu') : tx('Open menu')}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
          className={`grid size-11 place-items-center rounded-md border border-line-strong text-fg ${sheetOnly}`}
        >
          {menuOpen ? <X weight="bold" className="size-5" /> : <List weight="bold" className="size-5" />}
        </button>
        {/* Keeps the bar clear of the corner language pill when the page margin is too narrow for it. */}
        <LanguageMenuRoom maxWidth="1880px" />
      </nav>

      {menuOpen && (
        <div className={`max-h-[calc(100dvh-72px)] overflow-y-auto overscroll-contain border-t border-line bg-ink-2 ${sheetOnly}`}>
          <div className="wrap grid grid-cols-1 gap-8 py-5 sm:grid-cols-2">
            <div>
              <div className="mb-5">
                <MobileAccountPanel onNavigate={close} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {topLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={close}
                    aria-current={isActive(pathname, link.href, home) ? 'page' : undefined}
                    className="flex h-12 items-center rounded-md border border-line px-4 text-base font-bold text-fg transition-colors hover:border-line-strong aria-[current=page]:border-accent aria-[current=page]:text-accent"
                  >
                    {tx(link.label)}
                  </Link>
                ))}
              </div>
              {menus.map((menu) => (
                <div key={menu.label} className="mt-6">
                  <p className="label mb-3">{tx(menu.label)}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {menu.items.map((link) => {
                      const ItemIcon = ICONS[link.href];
                      return (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={close}
                          aria-current={isActive(pathname, link.href, home) ? 'page' : undefined}
                          className="flex h-12 items-center gap-2.5 rounded-md border border-line px-4 text-[15px] font-bold text-fg transition-colors hover:border-line-strong aria-[current=page]:border-accent aria-[current=page]:text-accent"
                        >
                          {ItemIcon && <ItemIcon aria-hidden weight="duotone" className="size-5 shrink-0 text-accent" />}
                          <span className="truncate">{tx(link.label)}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div>
              <p className="label mb-3">{tx('Browser extension')}</p>
              <AddToBrowserButton className="mb-8" />
              <p className="label mb-3">{tx('News & markets')}</p>
              <div className="flex flex-wrap gap-2">
                {[MARKET_LINK, ...NEWS_LINKS.slice(0, 9)].map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md border border-line px-3 py-2 text-sm font-semibold text-fg/80 hover:border-line-strong hover:text-fg"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      </header>
    </>
  );
}

import { LanguageSwitch, ThemeToggle } from "@/components/AppShell";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/messages";
import { SITE } from "@/seo/config";
import { ABOUT, FAQ_PAGE, FOR_TEACHERS } from "@/seo/pages";
import { LogIn, Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";

const LINKS = [FOR_TEACHERS, FAQ_PAGE, ABOUT];

/** Header of every signed-out page: brand, links, language, theme and a sign-in button that is always in sight. */
export function SiteHeader() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [location]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const link = (path: string, label: string, className: string) => (
    <Link key={path} href={path} aria-current={location === path ? "page" : undefined} className={`rounded-md text-sm font-medium text-foreground-secondary hover:bg-muted hover:text-foreground aria-[current=page]:text-link ${className}`}>
      {label}
    </Link>
  );
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
      <div className="h-1 bg-brand" aria-hidden />
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-md">
          <BrandMark size={36} className="shrink-0 rounded-lg" />
          <span className="min-w-0">
            <span className="block text-lg font-semibold leading-tight tracking-tight">{SITE.name}</span>
            <span className="hidden text-xs text-link sm:block">{t("brand.tagline")}</span>
          </span>
        </Link>
        <nav aria-label={t("ui.site.nav")} className="hidden items-center gap-1 lg:flex">
          {LINKS.map((page) => link(page.path, t(page.nav), "px-3 py-2"))}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <LanguageSwitch className="hidden md:flex" />
          <ThemeToggle />
          <Button asChild size="sm">
            <Link href="/login">
              <LogIn className="h-4 w-4" aria-hidden />
              {t("ui.site.login")}
            </Link>
          </Button>
          <button
            type="button"
            className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-muted lg:hidden"
            aria-label={open ? t("shell.closeMenu") : t("ui.site.openMenu")}
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
          </button>
        </div>
      </div>
      {open && (
        <div id="site-menu" className="border-t border-border bg-card px-4 py-3 lg:hidden">
          <nav aria-label={t("ui.site.nav")} className="mx-auto grid max-w-6xl gap-1">
            {LINKS.map((page) => link(page.path, t(page.nav), "px-3 py-2.5"))}
          </nav>
          <LanguageSwitch className="mx-auto mt-2 max-w-6xl px-2 md:hidden" />
        </div>
      )}
    </header>
  );
}

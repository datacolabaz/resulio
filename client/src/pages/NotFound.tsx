import { Wordmark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/messages";
import { ArrowLeft, Home } from "lucide-react";
import { Link } from "wouter";

export default function NotFound() {
  // A link opened in a new tab has nothing to go back to.
  const canGoBack = window.history.length > 1;
  return (
    <main className="flex min-h-screen w-full flex-col bg-background text-foreground">
      <div className="bg-sidebar px-5 py-4 text-sidebar-foreground">
        <Link href="/" className="inline-block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring">
          <Wordmark />
        </Link>
      </div>
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-2xl border bg-card p-8 text-center shadow-card">
          <p className="font-[family-name:var(--font-display)] text-6xl font-bold text-link">404</p>
          <h1 className="mt-4 text-xl font-semibold">{t("app.notFound.title")}</h1>
          <p className="mt-2 text-foreground-secondary">{t("app.notFound.body")}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-2">
            {canGoBack && (
              <Button variant="outline" onClick={() => window.history.back()}>
                <ArrowLeft className="h-4 w-4" aria-hidden />
                {t("ui.missing.back")}
              </Button>
            )}
            <Button asChild>
              <Link href="/">
                <Home className="h-4 w-4" aria-hidden />
                {t("app.notFound.home")}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}

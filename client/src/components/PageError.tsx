import { Button } from "@/components/ui/button";
import { t } from "@/i18n/messages";
import { errorText } from "@/lib/format";
import { isMissingError } from "@/lib/queryRetry";
import { ArrowLeft, CloudOff, SearchX } from "lucide-react";
import { Link } from "wouter";

/** A whole page that can't be shown: a wrong or deleted link, or a failed load. Always offers a way out. */
export function PageError({ error, backHref, backLabel, onRetry }: { error: unknown; backHref: string; backLabel?: string; onRetry?: () => void }) {
  const missing = isMissingError(error);
  const Icon = missing ? SearchX : CloudOff;
  return (
    <div role="alert" className="mx-auto mt-6 max-w-lg rounded-2xl border border-border bg-card p-8 text-center shadow-card">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-link">
        <Icon className="h-7 w-7" aria-hidden />
      </span>
      <h2 className="mt-4 text-xl font-semibold">{t(missing ? "ui.missing.title" : "ui.missing.failedTitle")}</h2>
      <p className="mt-2 text-sm text-foreground-secondary">{missing ? t("ui.missing.body") : errorText(error)}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href={backHref}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {backLabel ?? t("ui.missing.back")}
          </Link>
        </Button>
        {!missing && onRetry && <Button variant="outline" onClick={onRetry}>{t("ui.tryAgain")}</Button>}
      </div>
    </div>
  );
}

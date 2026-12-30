import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { t } from "@/i18n/messages";
import { useEffect, useState } from "react";

export type ConfirmOptions = {
  title?: string;
  /** What exactly is affected, e.g. the lesson's name and time. Shown as its own block. */
  subject?: { name: string; detail?: string };
  body: string;
  confirmLabel?: string;
  destructive?: boolean;
};

type Request = ConfirmOptions & { onConfirm: () => void };

let host: ((request: Request) => void) | null = null;

/** Asks before running `onConfirm`. Uses the app's own dialog, or the browser's when no `ConfirmHost` is mounted. */
export function confirmThen(options: string | ConfirmOptions, onConfirm: () => void) {
  const o = typeof options === "string" ? { body: options } : options;
  if (host) host({ ...o, onConfirm });
  else if (window.confirm([o.title, o.subject?.name, o.subject?.detail, o.body].filter(Boolean).join("\n"))) onConfirm();
}

/** Mounted once, in App. */
export function ConfirmHost() {
  const [request, setRequest] = useState<Request | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = (r: Request) => {
      setRequest(r);
      setOpen(true);
    };
    host = show;
    return () => {
      if (host === show) host = null;
    };
  }, []);
  // The request outlives `open` so the text does not vanish during the closing animation.
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request?.title ?? t("ui.confirm.title")}</AlertDialogTitle>
          {request?.subject && (
            <div className="rounded-xl bg-muted p-3 text-left text-sm">
              <div className="break-words font-semibold">{request.subject.name}</div>
              {request.subject.detail && <div className="text-foreground-secondary">{request.subject.detail}</div>}
            </div>
          )}
          <AlertDialogDescription>{request?.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("ui.confirm.no")}</AlertDialogCancel>
          <AlertDialogAction className={request?.destructive === false ? undefined : buttonVariants({ variant: "destructive" })} onClick={() => request?.onConfirm()}>
            {request?.confirmLabel ?? t("ui.confirm.yes")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

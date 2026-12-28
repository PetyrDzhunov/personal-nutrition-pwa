import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  cloneElement,
  type InputHTMLAttributes,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
} from "react";
import { cn } from "../lib/cn";

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={cn(
        "rounded-[2rem] border border-ink/10 bg-paper/85 p-5 shadow-[0_24px_60px_-44px_rgb(21_59_47_/_0.45)] backdrop-blur-sm sm:p-6",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-coral">{eyebrow}</p>
        <h1 className="mt-2 font-display text-4xl leading-[1.08] sm:text-5xl">{title}</h1>
        {description ? (
          <p className="mt-3 max-w-2xl text-sm leading-6 text-ink/60 sm:text-base">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "sun";

export function Button({
  variant = "primary",
  className,
  children,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const styles: Record<ButtonVariant, string> = {
    primary: "bg-ink text-paper hover:bg-forest",
    secondary: "border border-ink/15 bg-paper text-ink hover:bg-canvas",
    ghost: "text-ink/70 hover:bg-ink/5 hover:text-ink",
    danger: "bg-coral text-paper hover:bg-[#d75c40]",
    sun: "bg-sun text-ink hover:bg-[#f7d170]",
  };
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:cursor-not-allowed disabled:opacity-50",
        styles[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export const inputClass =
  "min-h-11 w-full rounded-2xl border border-ink/15 bg-white/70 px-3.5 py-2 text-sm text-ink outline-none transition placeholder:text-ink/35 focus:border-forest focus:ring-2 focus:ring-forest/15 disabled:opacity-50";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(inputClass, className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(inputClass, className)} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(inputClass, "min-h-24 resize-y", className)} {...props} />;
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  const generatedId = useId();
  const controlId = htmlFor ?? generatedId;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<{ id?: string }>, {
        id: (children.props as { id?: string }).id ?? controlId,
      })
    : children;
  return (
    <div className={cn("block", className)}>
      <label
        htmlFor={controlId}
        className="mb-1.5 block text-xs font-bold uppercase tracking-[0.12em] text-ink/55"
      >
        {label}
      </label>
      {control}
      {hint ? <span className="mt-1 block text-xs leading-5 text-ink/45">{hint}</span> : null}
      {error ? <span className="mt-1 block text-xs font-semibold text-coral">{error}</span> : null}
    </div>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "forest" | "coral" | "sun";
}) {
  const tones = {
    neutral: "bg-ink/5 text-ink/60",
    forest: "bg-forest/10 text-forest",
    coral: "bg-coral/10 text-coral",
    sun: "bg-sun/25 text-ink",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[0.68rem] font-bold uppercase tracking-[0.08em]",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-3xl border border-dashed border-ink/15 bg-canvas/60 p-6 text-center">
      <p className="font-display text-xl font-semibold">{title}</p>
      {description ? (
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-ink/55">{description}</p>
      ) : null}
      {children ? <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  );
}

export function Stat({
  label,
  value,
  unit,
  hint,
  accent = false,
}: {
  label: string;
  value: string;
  unit?: string;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        accent ? "border-forest/20 bg-forest text-paper" : "border-ink/10 bg-white/50",
      )}
    >
      <p
        className={cn(
          "text-[0.68rem] font-bold uppercase tracking-[0.14em]",
          accent ? "text-paper/60" : "text-ink/45",
        )}
      >
        {label}
      </p>
      <p className="mt-1.5 font-display text-2xl font-semibold leading-none sm:text-3xl">
        {value}
        {unit ? (
          <span
            className={cn(
              "ml-1 text-xs font-sans font-semibold",
              accent ? "text-paper/60" : "text-ink/45",
            )}
          >
            {unit}
          </span>
        ) : null}
      </p>
      {hint ? (
        <p className={cn("mt-2 text-xs", accent ? "text-paper/60" : "text-ink/45")}>{hint}</p>
      ) : null}
    </div>
  );
}

export function Alert({
  children,
  tone = "warning",
}: {
  children: ReactNode;
  tone?: "warning" | "info" | "danger";
}) {
  const tones = {
    warning: "border-sun/60 bg-sun/15 text-ink",
    info: "border-forest/20 bg-forest/5 text-ink",
    danger: "border-coral/30 bg-coral/10 text-ink",
  };
  return (
    <div
      role="status"
      className={cn("rounded-2xl border px-4 py-3 text-sm leading-6", tones[tone])}
    >
      {children}
    </div>
  );
}

export function AppDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm" />
        <DialogPrimitive.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-50 max-h-[92dvh] w-[calc(100vw-1.5rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[1.75rem] border border-ink/10 bg-paper p-5 shadow-2xl sm:p-6",
            wide ? "max-w-2xl" : "max-w-lg",
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <DialogPrimitive.Title className="font-display text-2xl font-semibold sm:text-3xl">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-2 text-sm leading-6 text-ink/55">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <DialogPrimitive.Close
              aria-label="Затвори"
              className="grid size-10 shrink-0 place-items-center rounded-full text-ink/50 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-coral"
            >
              <X className="size-5" aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          <div className="mt-5">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function ProgressBar({ value, max }: { value: number; max: number }) {
  const percent = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-ink/8" role="presentation">
      <div
        className="h-full rounded-full bg-forest transition-[width]"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

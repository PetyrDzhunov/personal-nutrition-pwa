import type { LucideIcon } from "lucide-react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

type PlaceholderPageProps = {
  eyebrow: string;
  title: string;
  description: string;
  icon: LucideIcon;
  upcoming: string[];
};

export function PlaceholderPage({
  eyebrow,
  title,
  description,
  icon: Icon,
  upcoming,
}: PlaceholderPageProps) {
  return (
    <section className="mx-auto max-w-3xl">
      <div className="rounded-[2.25rem] border border-ink/10 bg-paper/80 p-6 shadow-card backdrop-blur-sm sm:p-10">
        <div className="grid size-12 place-items-center rounded-2xl bg-forest text-paper">
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.24em] text-coral">
          {eyebrow}
        </p>
        <h1 className="mt-3 font-display text-4xl leading-tight sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-ink/65">{description}</p>

        <div className="mt-8 rounded-2xl bg-canvas p-5 sm:p-6">
          <p className="text-sm font-bold text-ink">Този екран предстои</p>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-ink/65">
            {upcoming.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-coral" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <Link
          to="/"
          className="mt-8 inline-flex items-center gap-2 rounded-full text-sm font-semibold text-forest transition hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-coral"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Към началото
        </Link>
      </div>
    </section>
  );
}

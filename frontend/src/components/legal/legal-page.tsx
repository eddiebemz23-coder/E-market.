import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';

export type LegalSection = {
  id: string;
  title: string;
  content: ReactNode;
};

type LegalPageProps = {
  title: string;
  eyebrow: string;
  summary: string;
  effectiveDate: string;
  icon: ReactNode;
  sections: LegalSection[];
  relatedLinks: { href: string; label: string }[];
};

export function LegalPage({
  title,
  eyebrow,
  summary,
  effectiveDate,
  icon,
  sections,
  relatedLinks,
}: LegalPageProps) {
  const navigation = (
    <ol className="space-y-1 text-sm">
      {sections.map((section) => (
        <li key={section.id}>
          <a
            href={`#${section.id}`}
            className="block rounded-lg px-3 py-2 text-ink-600 transition-colors hover:bg-bemz-50 hover:text-bemz-800"
          >
            {section.title}
          </a>
        </li>
      ))}
    </ol>
  );

  return (
    <div className="container-page py-6 sm:py-10">
      <div className="mx-auto max-w-6xl">
        <header className="relative overflow-hidden rounded-3xl border border-white/90 bg-white/80 p-6 shadow-card backdrop-blur-sm sm:p-10">
          <div className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full bg-bemz-100/70 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 right-24 size-56 rounded-full bg-pink-100/60 blur-3xl" />
          <div className="relative max-w-3xl">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-bemz-700 text-white shadow-sm">
              {icon}
            </div>
            <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-bemz-700">{eyebrow}</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl">{title}</h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-ink-600">{summary}</p>
            <p className="mt-5 inline-flex rounded-full border border-ink-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-ink-600">
              Effective {effectiveDate}
            </p>
          </div>
        </header>

        <details className="card mt-5 p-4 lg:hidden">
          <summary className="cursor-pointer text-sm font-semibold text-ink-900">On this page</summary>
          <nav aria-label={`${title} sections`} className="mt-3">
            {navigation}
          </nav>
        </details>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <aside className="sticky top-24 hidden lg:block">
            <div className="card p-4">
              <p className="px-3 pb-2 text-xs font-bold uppercase tracking-[0.14em] text-ink-400">On this page</p>
              <nav aria-label={`${title} sections`}>{navigation}</nav>
            </div>
            <div className="mt-4 rounded-card border border-bemz-100 bg-bemz-50/70 p-4 text-xs leading-5 text-bemz-900">
              Plain-language policies for buyers and sellers across Africa. Mandatory consumer and data-protection
              rights in your country always take priority.
            </div>
          </aside>

          <article className="card p-5 sm:p-9">
            <div className="space-y-10">
              {sections.map((section) => (
                <section
                  key={section.id}
                  id={section.id}
                  aria-labelledby={`${section.id}-heading`}
                  className="scroll-mt-24"
                >
                  <h2
                    id={`${section.id}-heading`}
                    className="text-xl font-bold tracking-tight text-ink-950 sm:text-2xl"
                  >
                    {section.title}
                  </h2>
                  <div className="legal-copy mt-4">{section.content}</div>
                </section>
              ))}
            </div>

            <div className="mt-12 border-t border-ink-100 pt-6">
              <p className="text-sm font-semibold text-ink-900">Keep reading</p>
              <div className="mt-3 flex flex-wrap gap-3">
                {relatedLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 bg-white px-4 py-2 text-sm font-medium text-ink-700 transition-colors hover:border-bemz-300 hover:text-bemz-800"
                  >
                    {link.label}
                    <ArrowUpRight aria-hidden="true" className="size-4" />
                  </Link>
                ))}
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}

import React from 'react';

/**
 * Unified CNE filter container. Deliberately presentational: filtering,
 * permissions, live search, and backend requests stay with the calling page.
 * Visual treatment uses the shared clinical teal surface tokens.
 */
export const FilterBarShell: React.FC<{
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, icon, children }) => (
  <section aria-label={`${title} filters`} className="cne-filter-shell relative isolate min-w-0 overflow-hidden rounded-2xl border border-teal-100 bg-white shadow-sm">
    <div className="cne-filter-heading relative flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b px-3 py-2.5 sm:px-4">
      <h2 className="cne-filter-title relative inline-flex max-w-full items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-bold">
        <span aria-hidden="true" className="inline-flex shrink-0 items-center text-teal-700">{icon}</span>
        <span>{title}</span>
      </h2>
      {subtitle && <span className="relative text-xs font-medium text-slate-600">{subtitle}</span>}
    </div>
    <div className="cne-filter-body relative min-w-0 px-3 py-2.5 sm:px-4 sm:py-3">
      {children}
    </div>
  </section>
);

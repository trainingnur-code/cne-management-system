import React from 'react';

/**
 * Unified CNE filter container. Deliberately presentational: filtering,
 * permissions, live search, and backend requests stay with the calling page.
 * Visual treatment matches the Quiz & Clinical Learning masthead.
 */
export const FilterBarShell: React.FC<{
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, icon, children }) => (
  <section aria-label={`${title} filters`} className="cne-filter-shell relative isolate min-w-0 overflow-hidden rounded-2xl border border-teal-100 bg-white shadow-sm">
    <div className="relative flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-teal-100/80 bg-gradient-to-r from-white via-cyan-50 to-teal-100 px-3 py-2.5 sm:px-4">
      <div className="pointer-events-none absolute -right-4 -top-12 h-28 w-28 rounded-full border-[18px] border-white/30" aria-hidden="true" />
      <h2 className="relative inline-flex max-w-full items-center gap-2 rounded-full border border-teal-100 bg-teal-100/90 px-2.5 py-1 text-xs font-bold text-teal-900">
        <span aria-hidden="true" className="inline-flex shrink-0 items-center text-teal-700">{icon}</span>
        <span>{title}</span>
      </h2>
      {subtitle && <span className="relative text-xs font-medium text-slate-600">{subtitle}</span>}
    </div>
    <div className="relative min-w-0 bg-white px-3 py-2.5 sm:px-4 sm:py-3">
      {children}
    </div>
  </section>
);

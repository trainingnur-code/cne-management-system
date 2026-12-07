import { PageHeader } from './PageHeader';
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
    <PageHeader title={title} subtitle={subtitle} icon={icon} endIcon={<span className="cne-header-end-icon">{icon}</span>} embedded/>
    <div className="cne-filter-body relative min-w-0 px-3 py-2.5 sm:px-4 sm:py-3">
      {children}
    </div>
  </section>
);

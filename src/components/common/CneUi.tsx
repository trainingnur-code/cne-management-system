import React from 'react';
import { Loader2 } from 'lucide-react';

// Presentation only. Native DOM elements, event handlers, form semantics,
// children and caller classes are preserved; no hooks, state or data requests.
// Screen styling is opt-in through data-cne-ui and scoped away from Quiz.
type DivProps = React.ComponentPropsWithoutRef<'div'>;
export const CneCard = (props: DivProps) => <div {...props} data-cne-ui="card"/>;
export const CneSection = (props: React.ComponentPropsWithoutRef<'section'>) => <section {...props} data-cne-ui="card"/>;
export const CneStatCard = (props: DivProps) => <div {...props} data-cne-ui="stat"/>;
export const CneButton = (props: React.ComponentPropsWithoutRef<'button'>) => <button {...props} data-cne-ui="button"/>;
export const CneInput = (props: React.ComponentPropsWithoutRef<'input'>) => <input {...props} data-cne-ui="input"/>;
export const CneSelect = (props: React.ComponentPropsWithoutRef<'select'>) => <select {...props} data-cne-ui="select"/>;
export const CneToolbar = (props: DivProps) => <div {...props} data-cne-ui="toolbar"/>;
export const CneTableShell = (props: DivProps) => <div {...props} data-cne-ui="table"/>;
export const CneStatusBadge = (props: React.ComponentPropsWithoutRef<'span'>) => <span {...props} data-cne-ui="badge"/>;
export const CneModalShell = (props: DivProps) => <div {...props} data-cne-ui="modal"/>;
export const CnePagination = (props: DivProps) => <div {...props} data-cne-ui="pagination"/>;
export const CneEmptyState = (props: DivProps) => <div {...props} data-cne-ui="empty"/>;
export const CneSpinner = (props: React.ComponentPropsWithoutRef<typeof Loader2>) => <Loader2 {...props} data-cne-ui="spinner"/>;

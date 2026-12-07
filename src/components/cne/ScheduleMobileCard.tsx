import { CneStatusBadge, CneToolbar } from '../common/CneUi';
import React from 'react';
import { Lock, MapPin, Calendar, Users } from 'lucide-react';
import { CNERecord, SessionUser } from '../../types';
import { isCneAuthorized, formatCneDateTimeDisplay, getCneTypeLabel, getCneTypeBadgeClass } from '../../utils';

export interface ScheduleMobileCardProps {
  cne?: CNERecord;
  cls?: CNERecord;
  user: SessionUser | null;
  isAreaIncharge: boolean;
  rpDisplay: string;
  onSelect?: (cne: CNERecord) => void;
  onOpenDetails?: (cne: CNERecord) => void;
  canOperate?: boolean;
  onEdit?: (cne: CNERecord) => void;
  onCancel?: (cne: CNERecord) => void;
}

export const ScheduleMobileCard: React.FC<ScheduleMobileCardProps> = React.memo(({
  cne,
  cls,
  user,
  isAreaIncharge,
  rpDisplay,
  onSelect,
  onOpenDetails
}) => {
  const item = cne || cls;
  if (!item) return null;

  const isCompleted = (item.status || '').toLowerCase() === 'completed';
  const isCanceled = (item.status || '').toLowerCase().includes('cancel');

  const handleClick = () => {
    if (onOpenDetails) {
      onOpenDetails(item);
    } else if (onSelect) {
      onSelect(item);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleClick(); } }}
      onClick={handleClick}
      className="cne-mobile-schedule-card min-w-0 p-3 border rounded-xl cursor-pointer space-y-2.5"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <CneToolbar className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider inline-flex items-center gap-1 ${getCneTypeBadgeClass(item.cneType)}`}
          >
            {getCneTypeLabel(item.cneType)}
          </span>
          {item.cneId && (
            <span className="break-all font-mono text-[10px] text-slate-500 font-semibold">
              #{item.cneId}
            </span>
          )}
        </CneToolbar>
        <CneStatusBadge
          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
            isCompleted
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : isCanceled
              ? 'bg-rose-50 text-rose-700 border border-rose-200'
              : 'bg-amber-50 text-amber-700 border border-amber-200'
          }`}
        >
          {isCompleted ? 'Completed' : isCanceled ? 'Canceled' : 'Scheduled'}
        </CneStatusBadge>
      </div>

      <div>
        <h4 className="text-sm font-bold text-slate-900 leading-snug break-words [overflow-wrap:anywhere]">
          {item.topic}
        </h4>
        {item.isLocked && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 mt-1">
            <Lock className="w-2.5 h-2.5" /> Questions Locked
          </span>
        )}
      </div>

      <div className="cne-mobile-schedule-meta space-y-1.5 text-xs text-slate-600 pt-2 border-t">
        <CneToolbar className="flex min-w-0 flex-wrap items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="min-w-0 break-words [overflow-wrap:anywhere] font-medium text-slate-800">{item.area || '—'}</span>
          {isAreaIncharge && isCneAuthorized(user, item.area, item.cneType) && (
            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
              Your Ward
            </span>
          )}
        </CneToolbar>

        <CneToolbar className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="min-w-0 break-words [overflow-wrap:anywhere] font-medium text-slate-800">{formatCneDateTimeDisplay(item.date, item.toDate)}</span>
        </CneToolbar>

        <CneToolbar className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-teal-600 shrink-0" />
          <span className="font-semibold text-teal-800">{item.participantCount ?? 0} confirmed participants</span>
        </CneToolbar>
        <CneToolbar className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="min-w-0 break-words [overflow-wrap:anywhere]" title={rpDisplay}>
            <strong className="text-slate-700 font-semibold">RP:</strong> {rpDisplay}
          </span>
        </CneToolbar>
      </div>
    </div>
  );
});

ScheduleMobileCard.displayName = 'ScheduleMobileCard';

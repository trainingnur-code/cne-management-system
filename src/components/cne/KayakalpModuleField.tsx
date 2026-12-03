import React from 'react';
import { KayakalpModule } from '../../types';

/** Optional name-only classification. Master IDs are never stored on CNE rows. */
interface Props {
  id: string;
  modules: KayakalpModule[];
  value: string;
  onChange: (moduleName: string) => void;
  disabled?: boolean;
}

export const KayakalpModuleField: React.FC<Props> = ({
  id, modules, value, onChange, disabled = false
}) => {
  const active = modules.filter((m) => m.status === 'ACTIVE');
  const available = active.some((m) => m.name === value);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-bold uppercase tracking-wider text-slate-700">
        Kayakalp Training Module <span className="font-medium normal-case tracking-normal text-slate-500">(Optional)</span>
      </label>
      <select id={id} value={value} disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-60">
        <option value="">Not applicable / No module selected</option>
        {value && !available && (
          <option value={value}>{value} (Current — inactive or renamed)</option>
        )}
        {active.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
      </select>
    </div>
  );
};

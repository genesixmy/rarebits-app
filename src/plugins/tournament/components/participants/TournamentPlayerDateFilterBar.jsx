import React from 'react';
import {
  PLAYER_DATE_FILTER_DEFINITIONS,
  normalizeTournamentPlayerDateFilter,
} from '@/plugins/tournament/config/playerDateFilters.js';

const TournamentPlayerDateFilterBar = ({
  value = 'all',
  onChange,
  label = 'Date Range',
}) => {
  const normalizedValue = normalizeTournamentPlayerDateFilter(value);

  return (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {PLAYER_DATE_FILTER_DEFINITIONS.map((definition) => {
          const isActive = definition.value === normalizedValue;
          return (
            <button
              key={definition.value}
              type="button"
              onClick={() => onChange?.(definition.value)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                isActive
                  ? 'border-primary/30 bg-primary/10 text-primary'
                  : 'border-border bg-white text-muted-foreground hover:border-primary/20 hover:text-foreground'
              }`}
            >
              {definition.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default TournamentPlayerDateFilterBar;

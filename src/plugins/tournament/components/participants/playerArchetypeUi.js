const playerArchetypeToneClassMap = {
  crown: 'border-amber-300 bg-amber-50 text-amber-700',
  streak: 'border-rose-300 bg-rose-50 text-rose-700',
  match: 'border-cyan-300 bg-cyan-50 text-cyan-700',
  attendance: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  general: 'border-slate-300 bg-slate-100 text-slate-700',
};

export const getPlayerArchetypeBadgeClass = (tone) => (
  playerArchetypeToneClassMap[tone] || playerArchetypeToneClassMap.general
);

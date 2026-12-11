// The latest `columns` weeks of a run of days (oldest first, each { date: "2026-12-08", ... }), for a graph with a
// column per week and Sunday on top: those days, each with the column and row it goes in (both from 1).
// The run's first week may start midweek, and its last one usually stops before Saturday.
export function latestWeeks(days, columns) {
  if (!days.length || columns < 1) return [];
  const first = new Date(days[0].date).getUTCDay();
  const skipped = Math.max(0, Math.ceil((days.length + first) / 7) - columns); // the oldest weeks, which don't fit
  const start = Math.max(0, skipped * 7 - first);
  return days.slice(start).map((day, i) => {
    const at = start + i + first;
    return { ...day, column: Math.floor(at / 7) - skipped + 1, row: (at % 7) + 1 };
  });
}

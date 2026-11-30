import { CHECKLIST, GROUPS } from '../data/checklist';
import type { Review } from '../types';

export const PERMIT_SUMMARY_CONDITIONS = ['OK', 'NOT OK', 'N/A'] as const;
type SummaryCondition = typeof PERMIT_SUMMARY_CONDITIONS[number];
interface StatusSummary {
  total: number;
  missing: number;
  counts: Record<SummaryCondition, number>;
  percentages: Record<SummaryCondition, number>;
}
interface GroupSummary extends StatusSummary { group: string; title: string }
const emptySummary = (): StatusSummary => ({ total: 0, missing: 0, counts: { OK: 0, 'NOT OK': 0, 'N/A': 0 }, percentages: { OK: 0, 'NOT OK': 0, 'N/A': 0 } });

function setPercentages(row: StatusSummary) {
  for (const condition of PERMIT_SUMMARY_CONDITIONS) row.percentages[condition] = row.total ? row.counts[condition] / row.total * 100 : 0;
}

export function summarizePermitReview(items: Review['items']) {
  const byGroup: Record<string, GroupSummary> = {};
  for (const [group, definition] of Object.entries(GROUPS)) byGroup[group] = { ...emptySummary(), group, title: definition.title };
  const overall = emptySummary();
  for (const item of CHECKLIST) {
    if (item.priority === 'blue') continue;
    const row = byGroup[item.group];
    row.total++;
    overall.total++;
    const condition = items[item.id]?.condition;
    if (condition && Object.hasOwn(row.counts, condition)) {
      row.counts[condition]++;
      overall.counts[condition]++;
    } else {
      row.missing++;
      overall.missing++;
    }
  }
  const groups = Object.values(byGroup).filter(row => row.total > 0);
  for (const row of groups) setPercentages(row);
  setPercentages(overall);
  return { groups, overall };
}

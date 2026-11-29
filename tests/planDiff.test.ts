import { expect, it } from 'vitest';
import { DEFAULT_HOUSEHOLD_INPUT as household, SAMPLE_AIR_QUALITY_PRESETS } from '../src/shared/constants.js';
import { buildMorningPlan } from '../src/shared/decisionEngine.js';
import { summarizePreviousPlan, computePlanDiff } from '../src/shared/planDiff.js';
import { PlanRequestSchema } from '../src/shared/validation.js';

it('explains a changed departure even when the same school bus still fits', () => {
  const reading = SAMPLE_AIR_QUALITY_PRESETS.delhi_severe_winter!;
  const first = buildMorningPlan(household, reading);
  const next = { ...household, schoolStartTime: '08:15', homeVentilation: 'sealed_windows' as const,
    childHasAsthmaOrSensitivity: !household.childHasAsthmaOrSensitivity };
  const second = buildMorningPlan(next, { ...reading, usAqi: reading.usAqi + 1 });
  const request = PlanRequestSchema.parse({ householdInput: next, previousPlanSummary: summarizePreviousPlan(first, household) });
  const diff = computePlanDiff(request.previousPlanSummary, second, next)!;
  expect(second.selectedModeId).toBe(first.selectedModeId);
  expect(diff.whatChanged).toContain('Departure time: 07:26 → 07:41.');
  expect(diff.changedInputs.join(' ')).toMatch(/Home ventilation:.*Child sensitivity:.*Air quality:/);
  expect(diff.whyItChanged).toContain('still fits');
});

it('still accepts a previous plan saved without an air-quality snapshot', () => {
  const plan = buildMorningPlan(household, SAMPLE_AIR_QUALITY_PRESETS.clean_morning!);
  const previous = summarizePreviousPlan(plan, household);
  delete previous.airQuality;
  expect(computePlanDiff(previous, plan, household)?.changedInputs).toEqual([]);
});

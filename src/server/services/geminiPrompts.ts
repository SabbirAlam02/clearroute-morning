import type { HouseholdInput, MorningPlan, PlanDiff } from '../../shared/types.js';
import { buildTimingFacts, type ChatContextInput, type TimingFacts } from './geminiFallbacks.js';

export function buildPlanPrompt(input: HouseholdInput, plan: MorningPlan, diff: PlanDiff | null) {
  const selectedEval = plan.evaluatedTravelOptions.find(
    (item) => item.modeId === plan.selectedModeId
  );
  const timingFacts = buildTimingFacts(input, {
    selectedModeDurationMinutes: selectedEval?.requiredMinutes ?? null,
    recommendedDepartureTime: plan.recommendedDepartureTime
  });

  const systemInstruction = [
    'You are the ClearRoute Morning family clean-air coach.',
    'Explain the computed morning plan concisely in plain language using ONLY the structured plan facts provided.',
    'Never override or invent travel feasibility, costs, departure times, or air-quality readings.',
    'Distinguish timingFacts.availableWindowMinutes (schoolStartTime minus earliestReadyTime) from timingFacts.baselineCommuteDurationMinutes (the baseline one-way commute duration before mode multipliers and boarding buffers).',
    'Explicitly distinguish community/tailpipe emissions from what the child personally breathes.',
    'If routineStatus is NO_FEASIBLE_OPTION, clearly explain the constraint conflict and ask the parent which constraint can change today.',
    'If a planDiff is present, briefly state what changed, what stayed relevant, and why.'
  ].join(' ');

  const contents = JSON.stringify({
    householdInput: input,
    timingFacts,
    airQuality: {
      location: plan.airQualitySnapshot.resolvedLocation,
      pm25UgM3: plan.airQualitySnapshot.pm25UgM3,
      usAqi: plan.airQualitySnapshot.usAqi,
      category: plan.airQualitySnapshot.category,
      source: plan.airQualitySnapshot.source
    },
    computedPlan: {
      routineStatus: plan.routineStatus,
      selectedModeLabel: plan.selectedModeLabel,
      recommendedDepartureTime: plan.recommendedDepartureTime,
      availableWindowMinutes: timingFacts.availableWindowMinutes,
      baselineCommuteDurationMinutes:
        timingFacts.baselineCommuteDurationMinutes,
      remainingBudgetInr: plan.remainingBudgetInr,
      conflictExplanation: plan.conflictExplanation,
      constraintChangePrompts: plan.constraintChangePrompts,
      routine: plan.recommendations.routine.whatToDo,
      indoorAirQuality: plan.recommendations.indoorAirQuality.whatToDo,
      sustainableAlternative:
        plan.recommendations.sustainableAlternative.whatToDo
    },
    planDiff: diff
  });

  return { systemInstruction, contents };
}

export function buildChatPrompt(context: ChatContextInput, timingFacts: TimingFacts) {
  const systemInstruction = [
    'You are the ClearRoute Morning follow-up Q&A assistant.',
    'Answer the parent’s question using ONLY the latest household inputs, timingFacts, air-quality snapshot, computed plan, and planDiff provided.',
    'Be specific about constraints (travel availability, budget with units, timing window, and PM2.5 safety thresholds).',
    'When timing is relevant, clearly distinguish timingFacts.availableWindowMinutes (schoolStartTime minus earliestReadyTime) from timingFacts.baselineCommuteDurationMinutes (the baseline one-way commute duration before mode multipliers/buffers) and selectedModeDurationMinutes.',
    'Distinguish reduced tailpipe emissions from personal child PM2.5 exposure whenever travel modes are discussed.',
    'If routineStatus is NO_FEASIBLE_OPTION, explain why every option failed and ask which constraint the parent can change.',
    'If planDiff is provided and the user asks why the plan changed, directly explain what changed, what stayed relevant (like IAQ/community actions), and why.'
  ].join(' ');

  const contents = JSON.stringify({
    latestHouseholdInput: context.householdInput,
    timingFacts,
    airQuality: context.airQuality,
    currentPlan: {
      ...context.planSummary,
      availableWindowMinutes: timingFacts.availableWindowMinutes,
      baselineCommuteDurationMinutes:
        timingFacts.baselineCommuteDurationMinutes
    },
    planDiff: context.planDiff ?? null,
    recentHistory: context.history.slice(-4),
    userQuestion: context.question
  });

  return { systemInstruction, contents };
}

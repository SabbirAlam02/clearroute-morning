import {
  ASSUMED_MOTORIZED_SPEED_KM_PER_HOUR,
  PM25_ACTIVE_COMMUTE_CAP_UG_M3,
  PM25_SENSITIVE_ACTIVE_CAP_UG_M3,
  SOLO_CAR_EMISSION_KG_PER_KM,
  TRAVEL_MODE_ORDER,
  TRAVEL_MODE_SPECS,
  US_AQI_ACTIVE_COMMUTE_CAP,
  US_AQI_SENSITIVE_ACTIVE_CAP,
  convertCurrencyToInr,
  formatCurrencyFromInr
} from './constants.js';
import type {
  ConstraintConflictOption,
  HouseholdInput,
  TravelConstraintChecks,
  TravelModeId,
  TravelOptionEvaluation
} from './types.js';
import { formatMinutesToTime, parseTimeToMinutes } from './validation.js';

export function estimateOneWayDistanceKm(commuteMinutes: number): number {
  return (commuteMinutes / 60) * ASSUMED_MOTORIZED_SPEED_KM_PER_HOUR;
}

export function computeAvailableWindowMinutes(
  earliestReadyTime: string,
  schoolStartTime: string
): number {
  return parseTimeToMinutes(schoolStartTime) - parseTimeToMinutes(earliestReadyTime);
}

/**
 * Shared constraint evaluator for any travel mode. All availability, budget, timing,
 * and smog-safety limits live here so variants follow one deterministic code path.
 */
export function checkTravelConstraints(
  modeId: TravelModeId,
  input: HouseholdInput,
  availableWindowMinutes: number,
  pm25UgM3: number,
  usAqi?: number
): TravelOptionEvaluation {
  const spec = TRAVEL_MODE_SPECS[modeId];
  const available = input.travelOptions[modeId];
  const dailyBudgetInr = convertCurrencyToInr(
    input.dailyBudget,
    input.budgetCurrency
  );
  const schoolStartMins = parseTimeToMinutes(input.schoolStartTime);

  const requiredMinutes =
    Math.round(input.commuteDurationMinutes * spec.durationMultiplier) +
    spec.boardingBufferMinutes;

  const roundTripKm = estimateOneWayDistanceKm(input.commuteDurationMinutes) * 2;
  const modeEmissions = roundTripKm * spec.emissionsKgCo2ePerStudentKm;
  const soloCarEmissions = roundTripKm * SOLO_CAR_EMISSION_KG_PER_KM;
  const emissionsKgCo2ePerRoundTrip = Number(modeEmissions.toFixed(2));
  const co2eSavedVsSoloCarKg = Number(
    Math.max(0, soloCarEmissions - modeEmissions).toFixed(2)
  );

  const activePm25Cap =
    spec.maxSafePm25UgM3 === null
      ? null
      : input.childHasAsthmaOrSensitivity
        ? PM25_SENSITIVE_ACTIVE_CAP_UG_M3
        : spec.maxSafePm25UgM3;
  const activeAqiCap = input.childHasAsthmaOrSensitivity
    ? US_AQI_SENSITIVE_ACTIVE_CAP
    : US_AQI_ACTIVE_COMMUTE_CAP;

  const exceedsPm25 = activePm25Cap !== null && pm25UgM3 > activePm25Cap;
  const exceedsAqi =
    activePm25Cap !== null && typeof usAqi === 'number' && usAqi > activeAqiCap;

  const constraints: TravelConstraintChecks = {
    availability: available,
    budget: spec.costInr <= dailyBudgetInr,
    timing: requiredMinutes <= availableWindowMinutes,
    airQualitySafety: !exceedsPm25 && !exceedsAqi,
    activeDuration:
      spec.maxSafeDurationMinutes === null ||
      requiredMinutes <= spec.maxSafeDurationMinutes
  };

  const rejectionReasons: string[] = [];

  if (!constraints.availability) {
    rejectionReasons.push(
      `${spec.label} is marked unavailable ("No") in household travel options.`
    );
  }
  if (!constraints.budget) {
    const gapInr = spec.costInr - dailyBudgetInr;
    rejectionReasons.push(
      `Cost ${formatCurrencyFromInr(spec.costInr, input.budgetCurrency)} exceeds daily budget ${formatCurrencyFromInr(dailyBudgetInr, input.budgetCurrency)} by ${formatCurrencyFromInr(gapInr, input.budgetCurrency)}.`
    );
  }
  if (!constraints.timing) {
    rejectionReasons.push(
      `Needs ${requiredMinutes} min door-to-door, which exceeds the ${availableWindowMinutes} min window between ${input.earliestReadyTime} ready time and ${input.schoolStartTime} start.`
    );
  }
  if (!constraints.airQualitySafety && activePm25Cap !== null) {
    rejectionReasons.push(
      `Outdoor air (PM2.5 ${pm25UgM3.toFixed(1)} µg/m³${typeof usAqi === 'number' ? `, US AQI ${usAqi}` : ''}) exceeds the child active-commute safety cap (${activePm25Cap.toFixed(1)} µg/m³ / US AQI ${activeAqiCap}).`
    );
  }
  if (!constraints.activeDuration && spec.maxSafeDurationMinutes !== null) {
    rejectionReasons.push(
      `Active commute (${requiredMinutes} min) exceeds ${spec.maxSafeDurationMinutes} min urban roadside exertion cap.`
    );
  }

  const feasible = Object.values(constraints).every(Boolean);
  const recommendedDepartureTime = feasible
    ? formatMinutesToTime(schoolStartMins - requiredMinutes)
    : null;

  return {
    modeId,
    label: spec.label,
    available,
    feasible,
    constraints,
    estimatedCostInr: spec.costInr,
    estimatedCostDisplay: formatCurrencyFromInr(spec.costInr, input.budgetCurrency),
    requiredMinutes,
    recommendedDepartureTime,
    rejectionReasons,
    emissionsKgCo2ePerRoundTrip,
    co2eSavedVsSoloCarKg,
    exposureRiskLevel: computeExposureRiskLevel(spec.enclosedCabin, pm25UgM3),
    personalExposureSummary: spec.exposureNotes,
    emissionsSummary: spec.emissionsNotes
  };
}

/**
 * Evaluates school bus availability, budget fit, and morning timing constraints.
 * Referenced directly in the README and regression tests.
 */
export function evaluateBusAvailability(
  input: HouseholdInput,
  availableWindowMinutes: number,
  pm25UgM3: number,
  usAqi?: number
): TravelOptionEvaluation {
  return checkTravelConstraints(
    'schoolBus',
    input,
    availableWindowMinutes,
    pm25UgM3,
    usAqi
  );
}

export function evaluateAllTravelOptions(
  input: HouseholdInput,
  availableWindowMinutes: number,
  pm25UgM3: number,
  usAqi?: number
): TravelOptionEvaluation[] {
  return TRAVEL_MODE_ORDER.map((modeId) =>
    checkTravelConstraints(modeId, input, availableWindowMinutes, pm25UgM3, usAqi)
  );
}

function computeExposureRiskLevel(
  enclosedCabin: boolean,
  pm25UgM3: number
): 'Low' | 'Moderate' | 'High' {
  if (pm25UgM3 <= PM25_SENSITIVE_ACTIVE_CAP_UG_M3) {
    return 'Low';
  }
  if (!enclosedCabin && pm25UgM3 > PM25_ACTIVE_COMMUTE_CAP_UG_M3) {
    return 'High';
  }
  return 'Moderate';
}

export function commutePriorityFor(
  pm25UgM3: number,
  usAqi?: number
): 'smogPriority' | 'cleanAirPriority' {
  return pm25UgM3 > PM25_ACTIVE_COMMUTE_CAP_UG_M3 ||
    (usAqi !== undefined && usAqi > US_AQI_ACTIVE_COMMUTE_CAP)
    ? 'smogPriority'
    : 'cleanAirPriority';
}

export function selectBestTravelOption(
  evaluations: TravelOptionEvaluation[],
  pm25UgM3: number,
  usAqi?: number
): TravelOptionEvaluation | null {
  const priority = commutePriorityFor(pm25UgM3, usAqi);
  let best: TravelOptionEvaluation | null = null;
  for (const option of evaluations) {
    if (!option.feasible) continue;
    if (!best || TRAVEL_MODE_SPECS[option.modeId][priority] < TRAVEL_MODE_SPECS[best.modeId][priority]) {
      best = option;
    }
  }
  return best;
}

/**
 * Returns true only when `target` is the sole failing constraint for a travel mode,
 * ensuring conflict suggestions never claim one change unlocks a multi-failure route.
 */
function failsOnlyConstraint(
  constraints: TravelConstraintChecks,
  target: keyof TravelConstraintChecks
): boolean {
  return (
    !constraints[target] &&
    (Object.keys(constraints) as Array<keyof TravelConstraintChecks>).every(
      (key) => key === target || constraints[key]
    )
  );
}

export function buildConstraintConflictPrompts(
  input: HouseholdInput,
  evaluations: TravelOptionEvaluation[],
  availableWindowMinutes: number,
  pm25UgM3: number,
  usAqi?: number
): ConstraintConflictOption[] {
  const prompts: ConstraintConflictOption[] = [];
  const dailyBudgetInr = convertCurrencyToInr(
    input.dailyBudget,
    input.budgetCurrency
  );

  const unavailable = evaluations.filter(option => failsOnlyConstraint(option.constraints, 'availability'));
  const bus = unavailable.find(option => option.modeId === 'schoolBus');
  const sharedRide = unavailable.find(option =>
    option.modeId === 'carpool' || option.modeId === 'metroOrPublicTransit'
  );
  const alternatives = [bus, sharedRide].filter(option => option !== undefined);
  // Where no shared service fits, offer another mode only if availability alone blocks it.
  if (alternatives.length === 0 && unavailable[0]) alternatives.push(unavailable[0]);
  for (const option of alternatives) {
    prompts.push({
      constraint: `Travel availability (${option.label})`,
      suggestion: `Check whether ${option.label} is available (${option.estimatedCostDisplay}, ${option.requiredMinutes} min door-to-door).`
    });
  }

  const budgetBlocked = evaluations
    .filter((e) => failsOnlyConstraint(e.constraints, 'budget'))
    .sort((a, b) => a.estimatedCostInr - b.estimatedCostInr);

  if (budgetBlocked[0]) {
    const gapInr = budgetBlocked[0].estimatedCostInr - dailyBudgetInr;
    prompts.push({
      constraint: 'Daily budget',
      suggestion: `Increase daily budget by ${formatCurrencyFromInr(gapInr, input.budgetCurrency)} (to ${budgetBlocked[0].estimatedCostDisplay}) to unlock ${budgetBlocked[0].label}.`
    });
  }

  const schoolStartMinutes = parseTimeToMinutes(input.schoolStartTime);
  const timingBlocked = evaluations
    .filter((e) =>
      failsOnlyConstraint(e.constraints, 'timing') && e.requiredMinutes <= schoolStartMinutes
    )
    .sort((a, b) => a.requiredMinutes - b.requiredMinutes);

  if (timingBlocked[0]) {
    const extraMinutesNeeded =
      timingBlocked[0].requiredMinutes - availableWindowMinutes;
    const newReadyTime = formatMinutesToTime(
      parseTimeToMinutes(input.earliestReadyTime) - extraMinutesNeeded
    );
    prompts.push({
      constraint: 'Morning timing window',
      suggestion: `Leave ${extraMinutesNeeded} min earlier (by ${newReadyTime}) so ${timingBlocked[0].label} (${timingBlocked[0].requiredMinutes} min) reaches school before ${input.schoolStartTime}.`
    });
  }

  const hasSingleConstraintUnlock = prompts.length > 0;

  if (commutePriorityFor(pm25UgM3, usAqi) === 'smogPriority') {
    prompts.push({
      constraint: 'School schedule / smog advisory',
      suggestion: `With PM2.5 at ${pm25UgM3.toFixed(1)} µg/m³${usAqi === undefined ? '' : ` and US AQI at ${usAqi}`}, ask the school about remote smog-day learning or a delayed morning bell while arranging enclosed transport.`
    });
  }

  if (!hasSingleConstraintUnlock) {
    prompts.push({
      constraint: 'Available travel modes & constraints',
      suggestion:
        'No single constraint change unlocks a safe route today; enable an enclosed option (School Bus, Metro/Transit, or Carpool) and confirm budget and departure time.'
    });
  }

  return prompts.slice(0, 4);
}

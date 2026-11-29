import {
  ASSUMED_MOTORIZED_SPEED_KM_PER_HOUR,
  INR_PER_USD,
  PM25_ACTIVE_COMMUTE_CAP_UG_M3,
  PM25_MASK_RECOMMENDED_UG_M3,
  PM25_SENSITIVE_ACTIVE_CAP_UG_M3,
  SOLO_CAR_EMISSION_KG_PER_KM,
  TRAVEL_MODE_SPECS,
  convertCurrencyToInr,
  formatCurrencyFromInr
} from './constants.js';
import { buildConstraintConflictPrompts, commutePriorityFor } from './travelEvaluator.js';
import type {
  AirQualityReading,
  AssumptionEntry,
  ConstraintConflictOption,
  HouseholdInput,
  RecommendationBlock,
  TravelOptionEvaluation
} from './types.js';

function buildSharedDistanceAssumptions(
  input: HouseholdInput,
  estimatedOneWayDistanceKm: number
): AssumptionEntry[] {
  const entries: AssumptionEntry[] = [
    {
      label: 'Estimated one-way route distance',
      value: `${estimatedOneWayDistanceKm.toFixed(1)} km (from ${input.commuteDurationMinutes} min baseline × ${ASSUMED_MOTORIZED_SPEED_KM_PER_HOUR} km/h assumed urban morning speed)`
    },
    {
      label: 'Baseline solo-car emission factor',
      value: `${SOLO_CAR_EMISSION_KG_PER_KM} kg CO2e / passenger-km`
    }
  ];
  if (input.budgetCurrency === 'USD') {
    entries.push({
      label: 'Currency conversion used',
      value: `1 USD = ${INR_PER_USD} INR`
    });
  }
  return entries;
}

export function buildRoutineRecommendation(
  input: HouseholdInput,
  airQuality: AirQualityReading,
  selected: TravelOptionEvaluation | null,
  evaluations: TravelOptionEvaluation[],
  availableWindowMinutes: number,
  estimatedOneWayDistanceKm: number
): {
  block: RecommendationBlock;
  conflictExplanation: string | null;
  constraintChangePrompts: ConstraintConflictOption[];
} {
  const maskRequired =
    airQuality.pm25UgM3 >= PM25_MASK_RECOMMENDED_UG_M3 ||
    input.childHasAsthmaOrSensitivity;
  const baseAssumptions = buildSharedDistanceAssumptions(
    input,
    estimatedOneWayDistanceKm
  );

  if (!selected) {
    const conflictSummary = evaluations
      .map((item) => `${item.label}: ${item.rejectionReasons.join(' ')}`)
      .join(' | ');
    const constraintChangePrompts = buildConstraintConflictPrompts(
      input,
      evaluations,
      availableWindowMinutes,
      airQuality.pm25UgM3,
      airQuality.usAqi
    );
    const formattedBudget = formatCurrencyFromInr(
      convertCurrencyToInr(input.dailyBudget, input.budgetCurrency),
      input.budgetCurrency
    );

    return {
      conflictExplanation: `No travel option fits all active constraints (${input.city}, ${input.schoolStartTime} start, ${input.earliestReadyTime} earliest departure, ${formattedBudget} budget, PM2.5 ${airQuality.pm25UgM3.toFixed(1)} µg/m³). ${conflictSummary}`,
      constraintChangePrompts,
      block: {
        id: 'routine',
        title: 'Travel Conflict — No Feasible Option Today',
        whatToDo:
          'Hold departure until one household constraint is adjusted or verify whether the school offers remote/delayed-start smog relief today.',
        whyItFits: `Every travel mode was disqualified by your current availability, ${formattedBudget} budget, ${availableWindowMinutes}-minute morning window, or ${airQuality.pm25UgM3.toFixed(1)} µg/m³ outdoor PM2.5 safety rule.`,
        emissionsDifference: `Pausing an unplanned solo car trip avoids ~${(estimatedOneWayDistanceKm * 2 * SOLO_CAR_EMISSION_KG_PER_KM).toFixed(2)} kg CO2e of tailpipe emissions this morning.`,
        personalExposureDifference:
          'Keeping the child indoors while resolving transport prevents unmasked roadside PM2.5 spikes during severe winter morning inversion.',
        actionChecklist: constraintChangePrompts.map(
          (item) => `Adjust ${item.constraint}: ${item.suggestion}`
        ),
        assumptions: [
          ...baseAssumptions,
          {
            label: 'Child outdoor active-commute PM2.5 safety cap',
            value: `${(input.childHasAsthmaOrSensitivity ? PM25_SENSITIVE_ACTIVE_CAP_UG_M3 : PM25_ACTIVE_COMMUTE_CAP_UG_M3).toFixed(1)} µg/m³`
          }
        ]
      }
    };
  }

  const spec = TRAVEL_MODE_SPECS[selected.modeId];
  const maskAction = maskRequired
    ? 'Wear a snug child-sized N95/KF94 mask from doorstep to school building.'
    : 'Mask optional at current PM2.5; monitor midday spike alerts.';
  const cabinAction =
    selected.modeId === 'walkOrCycle'
      ? 'Choose shaded side streets away from heavy bus/truck lanes and keep pace steady.'
      : selected.modeId === 'schoolBus'
        ? 'Request closed bus windows along congested intersections and sit away from the rear exhaust.'
        : 'Set vehicle cabin vents to RECIRCULATE (never outside intake) during congested stretches.';

  const rankingReason = commutePriorityFor(airQuality.pm25UgM3, airQuality.usAqi) === 'smogPriority'
    ? 'polluted-morning travel priorities'
    : 'clean-air travel priorities';
  const rejectedSummary = evaluations
    .filter((item) => item.modeId !== selected.modeId)
    .map((item) =>
      item.feasible
        ? `${item.label} (feasible, ranked lower for ${rankingReason})`
        : `${item.label} (excluded: ${item.rejectionReasons[0]})`
    )
    .slice(0, 3)
    .join('; ');

  const emissionsDifference =
    selected.co2eSavedVsSoloCarKg > 0
      ? `Estimated ${selected.emissionsKgCo2ePerRoundTrip.toFixed(2)} kg CO2e per student round-trip — saves ~${selected.co2eSavedVsSoloCarKg.toFixed(2)} kg CO2e compared with a solo car trip.`
      : `Estimated ${selected.emissionsKgCo2ePerRoundTrip.toFixed(2)} kg CO2e per round-trip (solo vehicle adds congestion and gate idling).`;

  return {
    conflictExplanation: null,
    constraintChangePrompts: [],
    block: {
      id: 'routine',
      title: `Low-Emission Routine: ${selected.label}`,
      whatToDo: `Take the ${selected.label} departing at ${selected.recommendedDepartureTime} (${selected.estimatedCostDisplay}). ${maskAction}`,
      whyItFits: `Fits your ${input.schoolStartTime} start (${selected.requiredMinutes} min <= ${availableWindowMinutes} min window), stays within your ${formatCurrencyFromInr(convertCurrencyToInr(input.dailyBudget, input.budgetCurrency), input.budgetCurrency)} budget, and accounts for air in ${airQuality.cityQuery} (PM2.5 ${airQuality.pm25UgM3.toFixed(1)} µg/m³, US AQI ${airQuality.usAqi}). Other options: ${rejectedSummary}.`,
      emissionsDifference,
      personalExposureDifference: selected.personalExposureSummary,
      actionChecklist: [
        `Leave home at ${selected.recommendedDepartureTime} (${selected.requiredMinutes} min door-to-door for ${input.schoolStartTime} start).`,
        maskAction,
        cabinAction,
        'Wash hands and face immediately on school arrival to remove settled dust.'
      ],
      assumptions: [
        ...baseAssumptions,
        {
          label: `${selected.label} cost & emission factor`,
          value: `${formatCurrencyFromInr(spec.costInr, input.budgetCurrency)}, ${spec.emissionsKgCo2ePerStudentKm} kg CO2e / student-km`
        },
        {
          label: 'Travel time formula',
          value: `${input.commuteDurationMinutes} min × ${spec.durationMultiplier} + ${spec.boardingBufferMinutes} min buffer = ${selected.requiredMinutes} min`
        }
      ]
    }
  };
}

export function buildSustainableAlternativeRecommendation(
  input: HouseholdInput,
  selected: TravelOptionEvaluation | null
): RecommendationBlock {
  if (!input.travelOptions.schoolBus || !selected) {
    return {
      id: 'sustainable',
      title: 'Community Alternative: Verified Corridor Carpool & Clean School Bus Advocacy',
      whatToDo: `Organize a 3-family verified pickup corridor for the ${input.schoolStartTime} bell and ask your PTA/school transport office to expand electric or filtered school bus stops in ${input.city}.`,
      whyItFits:
        'Because the school bus is currently unavailable or constraints conflict, pooling nearby households immediately cuts gate congestion without exposing children to roadside walking in high smog.',
      emissionsDifference:
        'Every 3-family shared vehicle removes 2 solo morning cars (~67% reduction in per-family commuter tailpipe CO2e and school-gate NOx/PM).',
      personalExposureDifference:
        'Moving drop-offs into consolidated, idle-free vehicles lowers localized curbside PM2.5 spikes right where children step out at the school gate.',
      actionChecklist: [
        'Post an anonymous corridor-only notice (no child name or home address) using the Community Action panel below.',
        'Ask the school to designate an idle-free drop-off bay 100 m upwind of classroom windows.',
        'Propose staggered/hybrid severe-smog mornings when PM2.5 exceeds 200 µg/m³.'
      ],
      assumptions: [
        {
          label: 'Carpool consolidation basis',
          value: '3 students per shared vehicle vs. 3 separate 1-student private car trips'
        }
      ]
    };
  }

  return {
    id: 'sustainable',
    title: 'Community Alternative: Idle-Free School Gate & HEPA-Retrofitted Bus Drive',
    whatToDo: `Champion a parent-school "Engines Off at Pickup" zone at the ${input.city} gate and advocate for cabin air filtration or electric bus procurement on your ${input.schoolStartTime} route.`,
    whyItFits: `Your family already uses or has access to ${selected.label}; extending clean-air standards at the school gate multiplies impact across dozens of classrooms.`,
    emissionsDifference:
      'Eliminating 10 minutes of morning idling across 40 pickup cars avoids ~1.5–2.0 kg CO2e and dense curbside diesel/petrol exhaust every school morning.',
    personalExposureDifference:
      'Cutting gate idling directly lowers peak PM2.5 concentrations breathed by every student walking from buses/cars into classrooms — protecting both bus riders and walkers.',
    actionChecklist: [
      'Share the pre-written anonymous No-Idling gate reminder in your parent group below.',
      'Ask the school to move morning assembly indoors whenever US AQI exceeds 150.',
      'Partner with the PTA to check bus door seals and cabin air filters before peak winter smog months.'
    ],
    assumptions: [
      {
        label: 'Gate idling benchmark',
        value: '40 waiting vehicles × 10 min idling ≈ 0.04–0.05 kg CO2e/vehicle + concentrated curbside exhaust'
      }
    ]
  };
}

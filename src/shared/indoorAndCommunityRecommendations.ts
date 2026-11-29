import type { HouseholdInput, TravelOptionEvaluation, RecommendationBlock } from './types.js';
export { buildIndoorAirQualityRecommendation } from './indoorAirRecommendation.js';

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

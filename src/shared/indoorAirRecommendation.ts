import {
  HOME_VENTILATION_LABELS,
  IAQ_ACTION_COSTS_INR,
  PM25_ACTIVE_COMMUTE_CAP_UG_M3,
  formatCurrencyFromInr
} from './constants.js';
import type {
  AirQualityReading,
  AssumptionEntry,
  BudgetCurrency,
  HouseholdInput,
  RecommendationBlock
} from './types.js';

function buildIaqRecommendationBlock(params: {
  title: string;
  whatToDo: string;
  whyItFits: string;
  emissionsDifference: string;
  personalExposureDifference: string;
  draftGuidance: string;
  extraChecklist: string[];
  assumptions: AssumptionEntry[];
  remainingBudgetInr: number;
  currency: BudgetCurrency;
}): RecommendationBlock {
  return {
    id: 'indoor',
    title: params.title,
    whatToDo: params.whatToDo,
    whyItFits: params.whyItFits,
    emissionsDifference: params.emissionsDifference,
    personalExposureDifference: params.personalExposureDifference,
    actionChecklist: [params.draftGuidance, ...params.extraChecklist],
    assumptions: [
      ...params.assumptions,
      {
        label: 'Remaining daily budget after travel',
        value: formatCurrencyFromInr(params.remainingBudgetInr, params.currency)
      }
    ]
  };
}

export function buildIndoorAirQualityRecommendation(
  input: HouseholdInput,
  airQuality: AirQualityReading,
  remainingBudgetInr: number
): RecommendationBlock {
  const currency: BudgetCurrency = input.budgetCurrency;
  const pm25 = airQuality.pm25UgM3;
  const isHighSmog = pm25 > PM25_ACTIVE_COMMUTE_CAP_UG_M3;
  const ventilationLabel =
    HOME_VENTILATION_LABELS[input.homeVentilation].toLowerCase();

  const draftGuidance =
    input.homeVentilation === 'drafty_windows'
      ? 'Place rolled damp towels or low-cost foam weatherstripping along bedroom window/door gaps between 06:00 and 10:30 when winter inversion traps exhaust.'
      : input.homeVentilation === 'shared_hallway'
        ? 'Hang a heavy door sweep/curtain at the shared corridor entry and isolate one clean prep bedroom.'
        : 'Keep sealed windows closed during peak morning traffic and open only briefly if outdoor PM2.5 drops in afternoon.';

  if (
    input.homePurifier === 'hepa_purifier' &&
    remainingBudgetInr >= IAQ_ACTION_COSTS_INR.hepaOperationDaily
  ) {
    const estCostDisplay = formatCurrencyFromInr(
      IAQ_ACTION_COSTS_INR.hepaOperationDaily,
      currency
    );
    return buildIaqRecommendationBlock({
      title: 'Indoor Air Quality: HEPA Clean-Room Pre-Filtration + Window Sealing',
      whatToDo: `Run your portable HEPA purifier on Medium-High in the child’s sleeping/morning prep room 45 minutes before waking (${estCostDisplay} est. electricity + filter share), and keep doors shut.`,
      whyItFits: `Tailored to your existing HEPA purifier, ${ventilationLabel}, outdoor PM2.5 of ${pm25.toFixed(1)} µg/m³, and ${formatCurrencyFromInr(remainingBudgetInr, currency)} remaining daily budget after travel.`,
      emissionsDifference:
        'Using one single-room HEPA unit (~35W) adds minimal electricity demand (~0.03 kg CO2e/morning) compared with whole-house heating/filtration.',
      personalExposureDifference:
        'Reduces indoor PM2.5 inside the child’s prep room directly before school, cutting baseline overnight and morning lung burden — unlike outdoor transit choices which only help once outside.',
      draftGuidance,
      extraChecklist: [
        'Avoid incense, candles, or frying without kitchen exhaust during morning prep.',
        'Wet-mop hard floors instead of dry sweeping so settled fine dust is not resuspended.'
      ],
      assumptions: [
        {
          label: 'HEPA daily amortized cost estimate',
          value: `${estCostDisplay} (assuming ~35W × 8h overnight/morning run + amortized HEPA filter share)`
        },
        {
          label: 'Morning pre-filtration electricity CO2e',
          value: '0.035 kW × 1 h pre-school run = 0.035 kWh × ~0.82 kg CO2e/kWh grid factor ≈ 0.03 kg CO2e'
        }
      ],
      remainingBudgetInr,
      currency
    });
  }

  if (
    remainingBudgetInr >= IAQ_ACTION_COSTS_INR.diyFilterUpkeep &&
    (input.homePurifier === 'diy_box_fan' || isHighSmog)
  ) {
    const diyCostDisplay = formatCurrencyFromInr(
      IAQ_ACTION_COSTS_INR.diyFilterUpkeep,
      currency
    );
    return buildIaqRecommendationBlock({
      title: 'Indoor Air Quality: Single-Room Box-Fan MERV-13 Filtration + Draft Seal',
      whatToDo:
        input.homePurifier === 'diy_box_fan'
          ? `Run your DIY box-fan MERV-13 filter in the child’s closed bedroom during morning prep (${diyCostDisplay} upkeep share) and seal window gaps.`
          : `Use ${diyCostDisplay} of your ${formatCurrencyFromInr(remainingBudgetInr, currency)} remaining daily budget toward a single-room DIY box-fan + MERV-13 filter setup alongside zero-cost draft sealing.`,
      whyItFits: `Matches your home without a commercial HEPA purifier, addresses ${ventilationLabel}, and stays inside your ${formatCurrencyFromInr(remainingBudgetInr, currency)} post-travel budget.`,
      emissionsDifference:
        'A standard 45W fan + MERV-13 filter extends hardware life and keeps daily energy use low.',
      personalExposureDifference:
        'Directly lowers indoor fine particulate inhalation during the 10–14 hours a child spends at home, especially if windows are leaky during severe morning smog.',
      draftGuidance,
      extraChecklist: [
        'Keep kitchen exhaust on (or cover pans) during morning breakfast prep.',
        'Wet-wipe study table and bedside surfaces; avoid dry dusting.'
      ],
      assumptions: [
        {
          label: 'DIY MERV-13 filter amortized cost',
          value: `${diyCostDisplay} (filter + fan cost amortized over ~90 winter smog days)`
        }
      ],
      remainingBudgetInr,
      currency
    });
  }

  return buildIaqRecommendationBlock({
    title: 'Indoor Air Quality: Zero-Cost Inversion Timing & Source Control',
    whatToDo:
      'Seal bedroom window gaps with damp cloth/towels before 06:00, halt indoor smoke/frying aerosols during morning prep, and ventilate only if afternoon PM2.5 drops.',
    whyItFits: `Requires ${formatCurrencyFromInr(0, currency)} cash outlay, matching your ${formatCurrencyFromInr(remainingBudgetInr, currency)} post-travel budget and ${ventilationLabel} setup.`,
    emissionsDifference:
      'Zero additional electricity consumption while cutting indoor combustion spikes.',
    personalExposureDifference:
      'Prevents morning outdoor smog intrusion and indoor cooking PM2.5 peaks in the child’s breathing zone at zero cost.',
    draftGuidance,
    extraChecklist: [
      'Wet-mop floors instead of dry sweeping before the child wakes.',
      'Hold outdoor balcony/courtyard play until afternoon mixing lowers ambient PM2.5.'
    ],
    assumptions: [
      {
        label: 'Behavioral & draft-sealing cost',
        value: `${formatCurrencyFromInr(0, currency)} using household materials`
      }
    ],
    remainingBudgetInr,
    currency
  });
}

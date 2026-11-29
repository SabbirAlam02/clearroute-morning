import { useEffect, useRef, useState } from 'react';
import type { PreviousPlanSummaryInput } from '../../shared/decisionEngine.js';
import type { AirQualityReading, HouseholdInput, PlanResponsePayload } from '../../shared/types.js';
import { generateMorningPlan } from '../api/client.js';

interface GeneratedPlan {
  household: HouseholdInput;
  response: PlanResponsePayload;
}

function summarizePreviousPlan(current: GeneratedPlan): PreviousPlanSummaryInput {
  const { plan } = current.response;
  return {
    selectedModeId: plan.selectedModeId,
    selectedModeLabel: plan.selectedModeLabel,
    recommendedDepartureTime: plan.recommendedDepartureTime,
    allocatedTravelCostInr: plan.allocatedTravelCostInr,
    indoorActionTitle: plan.recommendations.indoorAirQuality.title,
    sustainableActionTitle: plan.recommendations.sustainableAlternative.title,
    householdInput: current.household
  };
}

export function useMorningPlan() {
  const [current, setCurrent] = useState<GeneratedPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);
  useEffect(() => () => { latest.current++; }, []);

  async function generate(
    household: HouseholdInput,
    reading: AirQualityReading | null,
    applyReading: (snapshot: AirQualityReading) => void
  ) {
    const request = ++latest.current;
    setLoading(true);
    setError(null);
    const otherCity = reading?.dataOrigin === 'live' &&
      reading.cityQuery.trim().toLowerCase() !== household.city.trim().toLowerCase();
    try {
      const response = await generateMorningPlan({
        householdInput: household,
        airQuality: otherCity ? undefined : reading ?? undefined,
        previousPlanSummary: current ? summarizePreviousPlan(current) : undefined
      });
      if (request !== latest.current) return;
      setCurrent({ household, response });
      applyReading(response.plan.airQualitySnapshot);
    } catch (cause) {
      if (request === latest.current) {
        setError(cause instanceof Error ? cause.message :
          'Could not generate morning plan. Try selecting sample or manual air-quality data.');
      }
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }

  function reset() {
    latest.current++;
    setCurrent(null);
    setError(null);
    setLoading(false);
  }

  return { current, loading, error, generate, reset };
}

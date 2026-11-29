import { useState } from 'react';
import { DEFAULT_HOUSEHOLD_INPUT, TRAVEL_MODE_ORDER } from '../shared/constants.js';
import type { HouseholdInput } from '../shared/types.js';
import { useAirQuality } from './hooks/useAirQuality.js';
import { useMorningPlan } from './hooks/useMorningPlan.js';
import { AirQualityBanner } from './components/AirQualityBanner.js';
import { CommunityActionPanel } from './components/CommunityActionPanel.js';
import { GeminiCoachPanel } from './components/GeminiCoachPanel.js';
import { HeaderBar } from './components/HeaderBar.js';
import { HouseholdForm } from './components/HouseholdForm.js';
import { PlanCards } from './components/PlanCards.js';
import { PlanComparisonDiff } from './components/PlanComparisonDiff.js';

function areHouseholdInputsEqual(a: HouseholdInput, b: HouseholdInput): boolean {
  return (
    a.city === b.city &&
    a.schoolStartTime === b.schoolStartTime &&
    a.earliestReadyTime === b.earliestReadyTime &&
    a.commuteDurationMinutes === b.commuteDurationMinutes &&
    a.dailyBudget === b.dailyBudget &&
    a.budgetCurrency === b.budgetCurrency &&
    a.homePurifier === b.homePurifier &&
    a.homeVentilation === b.homeVentilation &&
    a.childHasAsthmaOrSensitivity === b.childHasAsthmaOrSensitivity &&
    TRAVEL_MODE_ORDER.every(
      (modeId) => a.travelOptions[modeId] === b.travelOptions[modeId]
    )
  );
}

export function App() {
  const [householdInput, setHouseholdInput] = useState(DEFAULT_HOUSEHOLD_INPUT);
  const air = useAirQuality(householdInput.city);
  const plan = useMorningPlan();
  const planInputSnapshot = plan.current?.household;
  const planResult = plan.current?.response;

  function handleGeneratePlan(validatedInput: HouseholdInput) {
    return plan.generate(validatedInput, air.reading, air.capturePlanReading());
  }

  function handleResetDefaults() {
    setHouseholdInput(DEFAULT_HOUSEHOLD_INPUT);
    plan.reset();
  }

  const hasUnappliedFormEdits =
    planInputSnapshot !== undefined &&
    !areHouseholdInputsEqual(planInputSnapshot, householdInput);

  return (
    <div className="page-shell">
      <a href="#main-content" className="skip-link">
        Skip to main planner
      </a>

      <HeaderBar />

      <main id="main-content">
        <AirQualityBanner
          city={householdInput.city}
          airQuality={air.reading}
          airQualityError={air.error}
          samplePresets={air.samplePresets}
          loading={air.loading}
          onRefreshLive={air.refresh}
          onSelectSample={air.selectSample}
          onApplyManual={air.applyManual}
        />

        <div className="layout-grid">
          <HouseholdForm
            value={householdInput}
            onChange={setHouseholdInput}
            onSubmit={handleGeneratePlan}
            onResetDefaults={handleResetDefaults}
            hasGeneratedPlan={Boolean(planResult)}
            isSubmitting={plan.loading}
          />

          <div>
            {plan.error && (
              <div className="alert alert--danger" role="alert">
                <strong>Plan generation failed:</strong> {plan.error}
              </div>
            )}

            {!planResult ? (
              <section className="card" aria-labelledby="empty-plan-heading">
                <h2 id="empty-plan-heading">Ready to Build Your Morning Plan</h2>
                <p className="mb-sm">
                  Confirm your city, school start time, available travel modes,
                  and daily budget on the left, then select{' '}
                  <strong>Generate Morning Plan</strong>.
                </p>
                <p className="aq-meta mb-0">
                  All availability, budget, timing, and smog-safety limits are
                  enforced deterministically in code before Gemini explains your
                  plan.
                </p>
              </section>
            ) : (
              <>
                {hasUnappliedFormEdits && (
                  <div className="alert alert--warn" role="status">
                    Household inputs changed — select{' '}
                    <strong>Update Morning Plan</strong> to apply your new
                    constraints before asking follow-up questions.
                  </div>
                )}
                <PlanComparisonDiff diff={planResult.diff} />
                <PlanCards
                  plan={planResult.plan}
                  aiExplanation={planResult.aiExplanation}
                  currency={(planInputSnapshot ?? householdInput).budgetCurrency}
                />
                <GeminiCoachPanel
                  key={planResult.plan.planId}
                  householdInput={planInputSnapshot ?? householdInput}
                  airQuality={planResult.plan.airQualitySnapshot}
                  plan={planResult.plan}
                  planDiff={planResult.diff}
                />
              </>
            )}

            <CommunityActionPanel
              city={householdInput.city}
              schoolStartTime={householdInput.schoolStartTime}
              plan={planResult?.plan ?? null}
              notices={air.communityNotices}
              onNoticesUpdated={air.setCommunityNotices}
            />
          </div>
        </div>
      </main>

      <footer className="app-footer">
        ClearRoute Morning uses Open-Meteo hourly CAMS air quality, US EPA May
        2024 PM2.5 AQI breakpoints, deterministic household constraint rules, and
        Gemini AI grounded explanations.
      </footer>
    </div>
  );
}

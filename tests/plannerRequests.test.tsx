// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_HOUSEHOLD_INPUT, SAMPLE_AIR_QUALITY_PRESETS } from '../src/shared/constants.js';
import { buildMorningPlan } from '../src/shared/decisionEngine.js';
import type { AirQualityReading, PlanResponsePayload } from '../src/shared/types.js';
import * as api from '../src/client/api/client.js';
import { useAirQuality } from '../src/client/hooks/useAirQuality.js';
import { useMorningPlan } from '../src/client/hooks/useMorningPlan.js';

function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(finish => { resolve = finish; });
  return { promise, resolve };
}

const city = DEFAULT_HOUSEHOLD_INPUT.city;
const clean = SAMPLE_AIR_QUALITY_PRESETS.clean_morning!;
const smog = SAMPLE_AIR_QUALITY_PRESETS.delhi_severe_winter!;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps a chosen sample when bootstrap, live refresh and plan snapshot arrive late', async () => {
  const bootstrap = pending<api.BootstrapPayload>();
  const live = pending<AirQualityReading>();
  vi.spyOn(api, 'fetchBootstrap').mockReturnValue(bootstrap.promise);
  vi.spyOn(api, 'fetchLiveAirQuality').mockReturnValue(live.promise);
  const { result } = renderHook(() => useAirQuality(city));

  act(() => { void result.current.refresh(); });
  const applyPlanSnapshot = result.current.capturePlanReading();
  act(() => result.current.selectSample(clean));
  await act(async () => {
    bootstrap.resolve({
      airQuality: smog, airQualityError: 'Old error', samplePresets: [],
      communityNotices: [], geminiConfigured: false
    });
    live.resolve(smog);
    applyPlanSnapshot(smog);
  });
  expect(result.current.reading?.pm25UgM3).toBe(clean.pm25UgM3);
  expect(result.current.error).toBeNull();
  expect(result.current.loading).toBe(false);
});

it('keeps the planner empty after resetting an in-flight generation', async () => {
  const request = pending<PlanResponsePayload>();
  vi.spyOn(api, 'generateMorningPlan').mockReturnValue(request.promise);
  const applySnapshot = vi.fn();
  const { result } = renderHook(useMorningPlan);
  act(() => { void result.current.generate(DEFAULT_HOUSEHOLD_INPUT, clean, applySnapshot); });
  expect(result.current.loading).toBe(true);
  act(() => result.current.reset());
  await act(async () => {
    request.resolve({
      plan: buildMorningPlan(DEFAULT_HOUSEHOLD_INPUT, clean), diff: null,
      aiExplanation: { text: 'Test', source: 'Deterministic Fallback (Gemini Unavailable)',
        usedFallback: true, model: null, note: null }
    });
  });
  expect(result.current.current).toBeNull();
  expect(result.current.loading).toBe(false);
  expect(applySnapshot).not.toHaveBeenCalled();
});

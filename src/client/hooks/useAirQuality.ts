import { useEffect, useRef, useState } from 'react';
import { DEFAULT_HOUSEHOLD_INPUT, SAMPLE_AIR_QUALITY_PRESETS } from '../../shared/constants.js';
import type { AirQualityReading, CommunityNotice } from '../../shared/types.js';
import { fetchBootstrap, fetchLiveAirQuality, submitManualAirQuality } from '../api/client.js';

const defaultPresets = Object.entries(SAMPLE_AIR_QUALITY_PRESETS).map(
  ([key, reading]) => ({ key, reading })
);

export function useAirQuality(city: string) {
  const [reading, setReading] = useState<AirQualityReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [samplePresets, setSamplePresets] = useState(defaultPresets);
  const [communityNotices, setCommunityNotices] = useState<CommunityNotice[]>([]);
  // The latest choice owns the banner, even if an older request completes later.
  const selection = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const initialSelection = selection.current;
    async function bootstrap() {
      try {
        const data = await fetchBootstrap(DEFAULT_HOUSEHOLD_INPUT.city, controller.signal);
        if (controller.signal.aborted) return;
        if (data.samplePresets.length) setSamplePresets(data.samplePresets);
        setCommunityNotices(data.communityNotices);
        if (initialSelection === selection.current) {
          setReading(data.airQuality);
          setError(data.airQualityError);
        }
      } catch (cause) {
        if (initialSelection === selection.current) {
          setError(cause instanceof Error ? cause.message : 'Unable to load initial air-quality data.');
        }
      } finally {
        if (initialSelection === selection.current) setLoading(false);
      }
    }
    void bootstrap();
    return () => {
      selection.current = selection.current + 1;
      controller.abort();
    };
  }, []);

  async function requestReading(load: () => Promise<AirQualityReading>, fallback: string) {
    const request = ++selection.current;
    setLoading(true);
    setError(null);
    try {
      const next = await load();
      if (request === selection.current) setReading(next);
    } catch (cause) {
      if (request === selection.current) setError(cause instanceof Error ? cause.message : fallback);
    } finally {
      if (request === selection.current) setLoading(false);
    }
  }

  function refresh() {
    const query = city.trim();
    if (query.length < 2) {
      selection.current = selection.current + 1;
      setLoading(false);
      setError('Enter a city name of at least 2 characters first.');
      return;
    }
    return requestReading(() => fetchLiveAirQuality(query),
      'Live air-quality data unavailable. Choose a sample preset or manual entry.');
  }

  function applyManual(pm25UgM3: number) {
    return requestReading(
      () => submitManualAirQuality(city.trim() || DEFAULT_HOUSEHOLD_INPUT.city, pm25UgM3),
      'Unable to apply manual reading.'
    );
  }

  function selectSample(preset: AirQualityReading) {
    selection.current++;
    setReading({ ...preset, cityQuery: city.trim() || preset.cityQuery });
    setError(null);
    setLoading(false);
  }

  function capturePlanReading() {
    const savedSelection = selection.current;
    return (snapshot: AirQualityReading) => {
      if (savedSelection !== selection.current) return;
      selection.current = selection.current + 1;
      setReading(snapshot);
      setError(null);
      setLoading(false);
    };
  }

  return {
    reading, error, loading, samplePresets, communityNotices, setCommunityNotices,
    refresh, applyManual, selectSample, capturePlanReading
  };
}

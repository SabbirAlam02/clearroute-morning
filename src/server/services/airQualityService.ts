import { z } from 'zod';
import {
  classifyUsAqi,
  computeUsAqiFromPm25,
  evaluateAirQualityStaleness
} from '../../shared/airQualityUtils.js';
import type { AirQualityReading } from '../../shared/types.js';
import { BoundedTtlCache } from './boundedCache.js';

const CACHE_TTL_MS = 15 * 60 * 1000;
const GEOCODE_TTL_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 5000;
const MAX_CACHE_ENTRIES = 200;

const geoResultSchema = z.object({
  name: z.string().trim().min(1),
  country: z.string().optional(),
  admin1: z.string().optional(),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180)
});
type GeoResult = z.infer<typeof geoResultSchema>;
const geoResponseSchema = z.object({ results: z.array(geoResultSchema).optional() });

const utcObservationTime = z.string().datetime({ local: true, offset: true })
  // The request specifies GMT; timestamps without an explicit offset are in UTC.
  .transform(time => /(?:Z|[+-]\d{2}:?\d{2})$/.test(time) ? time : time + 'Z')
  .refine(time => Number.isFinite(Date.parse(time)))
  .transform(time => new Date(time).toISOString());
const pollutantValue = z.number().finite().nonnegative();
const currentResponseSchema = z.object({
  current: z.object({
    time: utcObservationTime,
    pm2_5: pollutantValue,
    pm10: pollutantValue.nullish(),
    us_aqi: pollutantValue.nullish()
  })
});

const CITY_QUERY_ALIASES = new Map([
  ['delhi-ncr', 'New Delhi'],
  ['delhi ncr', 'New Delhi'],
  ['ncr', 'New Delhi']
]);

export interface AirQualityFetchOutcome {
  ok: true;
  reading: AirQualityReading;
  cached: boolean;
}

export interface AirQualityFetchError {
  ok: false;
  code: 'NOT_FOUND' | 'UPSTREAM_UNAVAILABLE' | 'INVALID_RESPONSE';
  message: string;
}

export type FetchLike = typeof fetch;

export class AirQualityService {
  private readonly airQualityCache = new BoundedTtlCache<AirQualityReading>(
    MAX_CACHE_ENTRIES
  );
  private readonly geocodeCache = new BoundedTtlCache<GeoResult>(
    MAX_CACHE_ENTRIES
  );
  private readonly fetchImpl: FetchLike;
  private readonly nowFn: () => number;

  constructor(options?: { fetchImpl?: FetchLike; nowFn?: () => number }) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  public clearCache(): void {
    this.airQualityCache.clear();
    this.geocodeCache.clear();
  }

  public normalizeCityQuery(rawCity: string): string {
    const trimmed = rawCity.trim();
    const alias = CITY_QUERY_ALIASES.get(trimmed.toLowerCase());
    return alias ?? trimmed;
  }

  public async getAirQualityForCity(
    rawCity: string
  ): Promise<AirQualityFetchOutcome | AirQualityFetchError> {
    const cityKey = rawCity.trim().toLowerCase();
    const nowMs = this.nowFn();

    const cached = this.airQualityCache.get(cityKey, nowMs);
    if (cached) {
      const staleness = evaluateAirQualityStaleness(cached.timestampIso, nowMs);
      return {
        ok: true,
        cached: true,
        reading: {
          ...cached,
          isStale: staleness.isStale,
          staleReason: staleness.staleReason
        }
      };
    }

    const searchName = this.normalizeCityQuery(rawCity);

    let geo: GeoResult | null =
      this.geocodeCache.get(searchName.toLowerCase(), nowMs) ?? null;
    if (!geo) {
      const geoOutcome = await this.geocodeCity(searchName);
      if (!geoOutcome.ok) {
        return geoOutcome;
      }
      geo = geoOutcome.geo;
      this.geocodeCache.set(
        searchName.toLowerCase(),
        geo,
        GEOCODE_TTL_MS,
        nowMs
      );
    }

    const aqUrl = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
    aqUrl.searchParams.set('latitude', String(geo.latitude));
    aqUrl.searchParams.set('longitude', String(geo.longitude));
    aqUrl.searchParams.set('current', 'pm2_5,pm10,us_aqi');
    aqUrl.searchParams.set('timezone', 'GMT');

    const response = await this.fetchJson(aqUrl, 'Open-Meteo air-quality');
    if (!response.ok) return response;

    const parsed = currentResponseSchema.safeParse(response.data);
    if (!parsed.success) {
      return {
        ok: false,
        code: 'INVALID_RESPONSE',
        message: 'The live air-quality reading has invalid measurements or observation time. Select sample data or enter a local monitor reading.'
      };
    }
    const current = parsed.data.current;
    const normalizedIso = current.time;
    const pm25UgM3 = Number(current.pm2_5.toFixed(1));
    const pm10UgM3 = current.pm10 == null ? null : Number(current.pm10.toFixed(1));
    const usAqi = current.us_aqi == null ? computeUsAqiFromPm25(current.pm2_5) : Math.round(current.us_aqi);

    const staleness = evaluateAirQualityStaleness(normalizedIso, nowMs);
    const locationParts = [geo.name, geo.admin1, geo.country].filter(Boolean);

    const reading: AirQualityReading = {
      cityQuery: rawCity.trim(),
      resolvedLocation: `${locationParts.join(', ')} (${geo.latitude.toFixed(2)}°, ${geo.longitude.toFixed(2)}°)`,
      pm25UgM3,
      pm10UgM3,
      usAqi,
      category: classifyUsAqi(usAqi),
      source: 'Live · Open-Meteo Air Quality API',
      dataOrigin: 'live',
      timestampIso: normalizedIso,
      isStale: staleness.isStale,
      staleReason: staleness.staleReason,
      units: {
        pm25: 'µg/m³',
        pm10: 'µg/m³',
        usAqi: 'US AQI (0-500+)'
      }
    };

    this.airQualityCache.set(cityKey, reading, CACHE_TTL_MS, nowMs);

    return { ok: true, reading, cached: false };
  }

  private async geocodeCity(
    searchName: string
  ): Promise<{ ok: true; geo: GeoResult } | AirQualityFetchError> {
    const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
    geoUrl.searchParams.set('name', searchName);
    geoUrl.searchParams.set('count', '1');
    geoUrl.searchParams.set('language', 'en');
    geoUrl.searchParams.set('format', 'json');

    const response = await this.fetchJson(geoUrl, 'Geocoding');
    if (!response.ok) return response;

    const parsed = geoResponseSchema.safeParse(response.data);
    if (!parsed.success) {
      return {
        ok: false, code: 'INVALID_RESPONSE',
        message: 'Geocoding returned invalid location data. Try a nearby city or select sample data.'
      };
    }
    const geo = parsed.data.results?.[0];
    if (!geo) {
      return {
        ok: false, code: 'NOT_FOUND',
        message: `No location matched "${searchName}". Try a nearby major city, select sample data, or enter a manual PM2.5 reading.`
      };
    }
    return { ok: true, geo };
  }

  private async fetchJson(
    url: URL,
    service: string
  ): Promise<{ ok: true; data: unknown } | AirQualityFetchError> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await this.fetchImpl(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) {
        return {
          ok: false, code: 'UPSTREAM_UNAVAILABLE',
          message: `${service} service returned status ${response.status}. Select sample data or enter a manual reading.`
        };
      }
      return { ok: true, data: await response.json() };
    } catch (error) {
      if (error instanceof SyntaxError) {
        return {
          ok: false, code: 'INVALID_RESPONSE',
          message: `${service} returned unreadable data. Select sample data or enter a manual reading.`
        };
      }
      return {
        ok: false, code: 'UPSTREAM_UNAVAILABLE',
        message: `Unable to read data from the ${service} service. Select sample data or enter a manual reading.`
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

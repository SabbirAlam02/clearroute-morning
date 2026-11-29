import { asyncRoute, validationFailure } from '../http.js';
import { Router } from 'express';
import {
  classifyUsAqi,
  computeUsAqiFromPm25,
  truncatePm25,
  evaluateAirQualityStaleness
} from '../../shared/airQualityUtils.js';
import { SAMPLE_AIR_QUALITY_PRESETS } from '../../shared/constants.js';
import {
  CityNameSchema,
  ManualAirQualityInputSchema
} from '../../shared/validation.js';
import type { AirQualityService } from '../services/airQualityService.js';

export function createAirQualityRouter(
  airQualityService: AirQualityService
): Router {
  const router = Router();

  router.get('/', asyncRoute(async (req, res) => {
    const rawCity =
      typeof req.query.city === 'string' ? req.query.city : '';
    const parsedCity = CityNameSchema.safeParse(rawCity);

    if (!parsedCity.success) {
      res.status(400).json({
        status: 'invalid',
        error:
          parsedCity.error.issues[0]?.message ??
          'City query parameter is invalid.'
      });
      return;
    }

    const result = await airQualityService.getAirQualityForCity(parsedCity.data);
    if (!result.ok) {
      res.status(result.code === 'NOT_FOUND' ? 404 : 503).json({
        status: 'unavailable',
        code: result.code,
        error: result.message,
        samplePresets: Object.entries(SAMPLE_AIR_QUALITY_PRESETS).map(
          ([key, value]) => ({ key, reading: value })
        )
      });
      return;
    }

    res.json({
      status: 'ok',
      cached: result.cached,
      airQuality: result.reading
    });
  }));

  router.get('/samples', (_req, res) => {
    res.json({
      samples: Object.entries(SAMPLE_AIR_QUALITY_PRESETS).map(
        ([key, reading]) => ({ key, reading })
      )
    });
  });

  router.post('/manual', (req, res) => {
    const parsed = ManualAirQualityInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        status: 'invalid',
        ...validationFailure(parsed.error)
      });
      return;
    }

    const { city, pm25UgM3 } = parsed.data;
    const reportedPm25 = truncatePm25(pm25UgM3);
    const usAqi = computeUsAqiFromPm25(reportedPm25);
    const timestampIso = new Date().toISOString();
    const staleness = evaluateAirQualityStaleness(timestampIso);

    res.json({
      status: 'ok',
      airQuality: {
        cityQuery: city,
        resolvedLocation: `${city} (Manual Parent Entry)`,
        pm25UgM3: reportedPm25,
        pm10UgM3: null,
        usAqi,
        category: classifyUsAqi(usAqi),
        source: 'Manual · Parent-Entered Local Reading',
        dataOrigin: 'manual',
        timestampIso,
        isStale: staleness.isStale,
        staleReason: staleness.staleReason,
        units: {
          pm25: 'µg/m³',
          pm10: 'µg/m³',
          usAqi: 'US AQI (0-500+)'
        }
      }
    });
  });

  return router;
}

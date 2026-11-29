import { CHAT_HISTORY_LIMIT, CHAT_HISTORY_TEXT_LIMIT } from '../../shared/chatLimits.js';
import type {
  AirQualityReading,
  ChatMessage,
  ChatResponsePayload,
  CommunityCategory,
  CommunityNotice,
  HouseholdInput,
  MorningPlan,
  PlanDiff,
  PlanResponsePayload
} from '../../shared/types.js';
import type { PreviousPlanSummaryInput } from '../../shared/decisionEngine.js';

export interface SamplePresetItem {
  key: string;
  reading: AirQualityReading;
}

export interface BootstrapPayload {
  airQuality: AirQualityReading | null;
  airQualityError: string | null;
  samplePresets: SamplePresetItem[];
  communityNotices: CommunityNotice[];
  geminiConfigured: boolean;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload
      && typeof payload.error === 'string' ? payload.error : `Request failed (${response.status})`;
    throw new Error(message);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('The server returned an unreadable response. Please try again.');
  }
  return payload as T;
}

function postJson<T>(url: string, body: unknown): Promise<T> {
  return requestJson<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

export async function fetchBootstrap(
  city: string,
  signal?: AbortSignal
): Promise<BootstrapPayload> {
  return requestJson<BootstrapPayload>(
    `/api/bootstrap?city=${encodeURIComponent(city.trim())}`,
    { signal }
  );
}

export async function fetchLiveAirQuality(
  city: string,
  signal?: AbortSignal
): Promise<AirQualityReading> {
  const data = await requestJson<{ airQuality: AirQualityReading }>(
    `/api/air-quality?city=${encodeURIComponent(city.trim())}`,
    { signal }
  );
  return data.airQuality;
}

export async function submitManualAirQuality(
  city: string,
  pm25UgM3: number
): Promise<AirQualityReading> {
  const data = await postJson<{ airQuality: AirQualityReading }>('/api/air-quality/manual', { city: city.trim(), pm25UgM3 });
  return data.airQuality;
}

export async function generateMorningPlan(params: {
  householdInput: HouseholdInput;
  airQuality?: AirQualityReading;
  previousPlanSummary?: PreviousPlanSummaryInput;
}): Promise<PlanResponsePayload> {
  return postJson<PlanResponsePayload>('/api/plan', params);
}

export async function askCoachFollowUp(params: {
  question: string;
  householdInput: HouseholdInput;
  airQuality: AirQualityReading;
  plan: MorningPlan;
  planDiff: PlanDiff | null;
  history: ChatMessage[];
}): Promise<ChatResponsePayload> {
  const selectedEval = params.plan.evaluatedTravelOptions.find(
    (item) => item.modeId === params.plan.selectedModeId
  );
  return postJson<ChatResponsePayload>('/api/chat', {
      question: params.question,
      householdInput: params.householdInput,
      airQuality: params.airQuality,
      planSummary: {
        routineStatus: params.plan.routineStatus,
        selectedModeLabel: params.plan.selectedModeLabel,
        recommendedDepartureTime: params.plan.recommendedDepartureTime,
        availableWindowMinutes: params.plan.availableWindowMinutes,
        baselineCommuteDurationMinutes:
          params.plan.baselineCommuteDurationMinutes,
        selectedModeDurationMinutes: selectedEval?.requiredMinutes ?? null,
        allocatedTravelCostInr: params.plan.allocatedTravelCostInr,
        remainingBudgetInr: params.plan.remainingBudgetInr,
        conflictExplanation: params.plan.conflictExplanation,
        constraintChangePrompts: params.plan.constraintChangePrompts,
        routineWhat: params.plan.recommendations.routine.whatToDo,
        indoorWhat: params.plan.recommendations.indoorAirQuality.whatToDo,
        sustainableWhat:
          params.plan.recommendations.sustainableAlternative.whatToDo,
        rejectedModes: params.plan.evaluatedTravelOptions
          .filter((item) => !item.feasible)
          .map((item) => ({
            label: item.label,
            reasons: item.rejectionReasons
          }))
      },
      planDiff: params.planDiff,
      history: params.history.slice(-CHAT_HISTORY_LIMIT).map(({ role, content }) => ({
        role, content: content.trim().slice(0, CHAT_HISTORY_TEXT_LIMIT)
      }))
  });
}

export async function postCommunityNotice(params: {
  category: CommunityCategory;
  corridorZone: string;
  schoolWindow: string;
  message: string;
}): Promise<{ notice: CommunityNotice; notices: CommunityNotice[] }> {
  return postJson<{ notice: CommunityNotice; notices: CommunityNotice[] }>('/api/community', params);
}

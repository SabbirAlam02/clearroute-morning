import { afterEach, expect, it, vi } from 'vitest';
import { askCoachFollowUp, fetchBootstrap } from '../src/client/api/client.js';
import { DEFAULT_HOUSEHOLD_INPUT, SAMPLE_AIR_QUALITY_PRESETS } from '../src/shared/constants.js';
import { buildMorningPlan } from '../src/shared/decisionEngine.js';
import { ChatRequestSchema } from '../src/shared/validation.js';

afterEach(() => vi.unstubAllGlobals());

it('keeps a follow-up valid after a long coach reply and several earlier turns', async () => {
  const airQuality = SAMPLE_AIR_QUALITY_PRESETS.clean_morning!;
  const plan = buildMorningPlan(DEFAULT_HOUSEHOLD_INPUT, airQuality);
  const longReply = 'Detailed advice. '.repeat(60);
  const history = Array.from({ length: 8 }, (_, i) => ({
    role: 'assistant' as const, content: i === 7 ? longReply : String(i)
  }));
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const request = ChatRequestSchema.parse(JSON.parse(String(init.body)));
    expect(request.history.map(turn => turn.content)).toEqual([
      '2', '3', '4', '5', '6', longReply.slice(0, 600).trim()
    ]);
    return Response.json({ answer: 'Answer', source: 'test' });
  });
  vi.stubGlobal('fetch', send);
  await askCoachFollowUp({ householdInput: DEFAULT_HOUSEHOLD_INPUT, airQuality,
    plan, planDiff: null, question: 'What changed?', history });
  expect(send).toHaveBeenCalledOnce();
  expect(history[7]?.content).toBe(longReply);
});

it('reports unreadable successful responses and preserves API error messages', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response('<html>Loading</html>'))
    .mockResolvedValueOnce(Response.json({ error: 'Try again later' }, { status: 503 })));
  await expect(fetchBootstrap('Delhi')).rejects.toThrow('unreadable response');
  await expect(fetchBootstrap('Delhi')).rejects.toThrow('Try again later');
});

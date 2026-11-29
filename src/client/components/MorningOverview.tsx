import type { MorningPlan } from '../../shared/types.js';

export function MorningOverview({ plan }: { plan?: MorningPlan }) {
  if (!plan) {
    return (
      <section className="card overview" aria-labelledby="overview-heading">
        <h2 id="overview-heading">Plan your first morning</h2>
        <ol className="first-steps">
          <li>Check the air reading or choose a sample to try the planner.</li>
          <li>Enter your school time, travel options, and budget.</li>
          <li>Select <strong>Generate Morning Plan</strong> to see your route.</li>
        </ol>
        <a href="#city-input">Start with my city →</a>
      </section>
    );
  }
  return (
    <section className="card overview" aria-labelledby="overview-heading">
      <h2 id="overview-heading">Your morning at a glance</h2>
      {plan.selectedModeLabel ? (
        <dl className="route-facts">
          <div><dt>Travel by</dt><dd>{plan.selectedModeLabel}</dd></div>
          <div><dt>Leave by</dt><dd>{plan.recommendedDepartureTime}</dd></div>
        </dl>
      ) : <p>No route fits all your choices. Review the suggested changes below.</p>}
      <a href="#city-input">Change my details →</a>
    </section>
  );
}

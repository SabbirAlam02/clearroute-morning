export function HeaderBar() {
  return (
    <header className="app-header">
      <div className="masthead">
        <p className="app-header__eyebrow">School commute planner</p>
        <nav aria-label="Planner shortcuts">
          <a href="#household-form-heading">My morning</a>
          <a href="#plan-result">My plan</a>
        </nav>
      </div>
      <div className="hero-copy">
        <h1>ClearRoute <em>Morning</em></h1>
        <p className="app-header__question">Find a school route that fits today’s air, your budget, and the morning bell.</p>
      </div>
      <div className="sunrise" aria-hidden="true"><i /><b /></div>
    </header>
  );
}

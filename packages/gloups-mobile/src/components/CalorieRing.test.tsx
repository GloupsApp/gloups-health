import { render, screen } from '@testing-library/react-native';
import type { DaySummary } from '@gloups/contracts';
import { CalorieRing } from './CalorieRing';

const summary: DaySummary = {
  budgetKcal: 2420,
  baseBudgetKcal: 2100,
  activeKcal: 320,
  activeDoneKcal: 320,
  restingKcal: 2100,
  movingKcal: 320,
  usualMovingKcal: 240,
  usualSource: 'watch' as const,
  untilRaiseKcal: 0,
  recentActivity: [],
  deltaKcal: -550,
  planned: [],
  plannedKcal: 0,
  adjustKcal: 0,
  adjustment: null,
  hunger: null,
  asksHunger: false,
  fasted: [],
  steps: 8000,
  objectiveSource: 'measured' as const,
  consumedKcal: 1150,
  remainingKcal: 1270,
  protein: { consumedG: 68, targetG: 130 },
  carb: { consumedG: 126, targetG: 230 },
  fat: { consumedG: 42, targetG: 70 },
  fiber: { consumedG: 11, targetG: 30 },
  alcoholG: 0,
  pendingCount: 0,
  meals: [],
};

describe('CalorieRing', () => {
  it('shows the remaining calories and the three figures behind them', () => {
    render(<CalorieRing summary={summary} />);

    expect(screen.getByText('1 270')).toBeTruthy();
    expect(screen.getByText('restantes')).toBeTruthy();
    // The two figures the day is judged on, and nothing else.
    expect(screen.getByText('2 420')).toBeTruthy();
    expect(screen.getByText('1 150')).toBeTruthy();
  });

  it('shows only what the watch added past the usual day', () => {
    render(<CalorieRing summary={summary} />);

    expect(screen.getByLabelText('320 cal bougées, 80 de plus à manger')).toBeTruthy();
    expect(screen.getByText('+80')).toBeTruthy();
  });

  it('keeps the arithmetic to its own page', () => {
    render(<CalorieRing summary={summary} />);

    expect(screen.queryByText(/prévues/)).toBeNull();
    expect(screen.queryByText(/de base/)).toBeNull();
    expect(screen.getByLabelText("Plus actif que d'habitude")).toBeTruthy();
  });

  it('opens the arithmetic from a plain door on a day no watch followed', () => {
    render(<CalorieRing summary={{ ...summary, objectiveSource: 'estimated', activeKcal: 0, activeDoneKcal: 0 }} />);

    expect(screen.getByLabelText("D'où vient ce chiffre ?")).toBeTruthy();
  });

  it('carries the macros in the same card', () => {
    render(<CalorieRing summary={summary} />);

    expect(screen.getByLabelText('Protéines, 68 grammes sur 130')).toBeTruthy();
    expect(screen.getByText('126')).toBeTruthy();
    expect(screen.getByText('126 / 230 g')).toBeTruthy();
    expect(screen.getByText('11 / 30 g')).toBeTruthy();
  });

  it('says a macro went past its target without leaning on colour', () => {
    render(<CalorieRing summary={{ ...summary, protein: { consumedG: 152, targetG: 130 } }} />);

    expect(screen.getByLabelText('Protéines, 152 grammes sur 130, au-dessus')).toBeTruthy();
    expect(screen.getByText('152')).toBeTruthy();
  });

  it('draws no green arc on a day no watch followed', () => {
    render(
      <CalorieRing
        summary={{ ...summary, objectiveSource: 'estimated', usualSource: 'profile', activeKcal: 0, activeDoneKcal: 0, movingKcal: 552, steps: 0, budgetKcal: 2100, remainingKcal: 950 }}
      />,
    );
    expect(screen.queryByLabelText(/cal bougées/)).toBeNull();
    expect(screen.queryByText('Bougé')).toBeNull();
  });

  it('reads as a budget rather than a remainder on an untouched day', () => {
    render(
      <CalorieRing
        summary={{
          ...summary,
          activeKcal: 0,
          activeDoneKcal: 0,
          steps: 0,
          budgetKcal: 2100,
          consumedKcal: 0,
          remainingKcal: 2100,
        }}
      />,
    );
    expect(screen.getByText('à manger')).toBeTruthy();
  });

  it('counts the steps under what was moved', () => {
    render(<CalorieRing summary={summary} />);

    expect(screen.getByText('8 000 pas')).toBeTruthy();
  });

  it('shows alcohol under the macros, outside them', () => {
    render(<CalorieRing summary={{ ...summary, alcoholG: 18.2 }} />);

    expect(screen.getByText('hors macros')).toBeTruthy();
    expect(screen.getByText('127 cal')).toBeTruthy();
  });

  it('says when the movement shown is an old reading', () => {
    render(<CalorieRing summary={summary} readAt={new Date(Date.now() - 2 * 60 * 60 * 1000)} />);

    expect(screen.getByText('lu il y a 2 h')).toBeTruthy();
    expect(screen.queryByText('8 000 pas')).toBeNull();
  });

  it('shows how far the watch still is from the usual day', () => {
    render(
      <CalorieRing
        summary={{ ...summary, objectiveSource: 'estimated', activeKcal: 0, activeDoneKcal: 290, movingKcal: 410, usualMovingKcal: 410, untilRaiseKcal: 120, steps: 7716 }}
      />,
    );

    expect(screen.getByLabelText('290 cal bougées sur 410 habituelles')).toBeTruthy();
    expect(screen.getByText('/ 410')).toBeTruthy();
    expect(screen.queryByText('+0')).toBeNull();
    expect(screen.getByText('7 716 pas')).toBeTruthy();
  });

  it('says a day went over instead of stopping quietly at full', () => {
    render(
      <CalorieRing summary={{ ...summary, consumedKcal: 3000, remainingKcal: -580 }} />,
    );

    expect(screen.getByText('580')).toBeTruthy();
    expect(screen.getByText('de trop')).toBeTruthy();
    expect(screen.queryByText('restantes')).toBeNull();
  });

  it('tells VoiceOver how much more movement raises the objective', () => {
    render(
      <CalorieRing
        summary={{ ...summary, objectiveSource: 'estimated', activeDoneKcal: 290, usualMovingKcal: 410, untilRaiseKcal: 120 }}
      />,
    );

    expect(screen.getByLabelText(/290 calories bougées sur 410 habituelles\. Encore 120 et ton objectif du jour monte$/)).toBeTruthy();
  });
});

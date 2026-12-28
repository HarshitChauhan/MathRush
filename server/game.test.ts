import { describe, expect, it } from 'vitest';
import { generateQuestion, scoreGuess } from './game.js';

describe('accuracy scoring', () => {
  it('awards full points for an exact answer and never awards negative points', () => {
    expect(scoreGuess(42, 42)).toBe(1000);
    expect(scoreGuess(-1000, 42)).toBe(0);
    expect(scoreGuess(null, 42)).toBe(0);
  });

  it('scales partial credit by relative distance', () => {
    expect(scoreGuess(90, 100)).toBe(900);
    expect(scoreGuess(150, 100)).toBe(500);
  });
});

describe('question generation', () => {
  it('generates division questions with a non-zero divisor and a matching answer', () => {
    for (const difficulty of ['easy', 'medium', 'hard'] as const) {
      const question = generateQuestion(difficulty, ['division']);
      const [left, right] = question.text.replace(' = ?', '').split(' ÷ ').map(Number);
      expect(right).toBeGreaterThan(0);
      expect(Number((left! / right!).toFixed(2))).toBe(question.answer);
    }
  });

  it('rejects an empty operation list', () => {
    expect(() => generateQuestion('easy', [])).toThrow('Select at least one operation.');
  });
});

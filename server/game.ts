import type { Difficulty, Operation } from '../shared/protocol.js';

interface GeneratedQuestion {
  text: string;
  answer: number;
}

const rangeByDifficulty: Record<Difficulty, [number, number]> = {
  easy: [2, 12],
  medium: [10, 99],
  hard: [50, 999],
};

export function generateQuestion(difficulty: Difficulty, operations: Operation[]): GeneratedQuestion {
  if (operations.length === 0) throw new Error('Select at least one operation.');

  const operation = operations[Math.floor(Math.random() * operations.length)]!;
  const [min, max] = rangeByDifficulty[difficulty];
  const randomInt = (low: number, high: number) => Math.floor(Math.random() * (high - low + 1)) + low;
  let left = randomInt(min, max);
  let right = randomInt(min, max);
  let answer: number;
  let symbol: string;

  switch (operation) {
    case 'addition':
      answer = left + right;
      symbol = '+';
      break;
    case 'subtraction':
      if (right > left) [left, right] = [right, left];
      answer = left - right;
      symbol = '−';
      break;
    case 'multiplication':
      answer = left * right;
      symbol = '×';
      break;
    case 'division':
      if (difficulty !== 'hard') {
        answer = randomInt(min, max);
        right = randomInt(min, max);
        left = answer * right;
      } else {
        left = randomInt(100, 9999);
        right = randomInt(2, 99);
        answer = Math.round((left / right) * 100) / 100;
      }
      symbol = '÷';
      break;
  }

  return { text: `${left} ${symbol} ${right} = ?`, answer };
}

export function scoreGuess(guess: number | null, correctAnswer: number): number {
  if (guess === null || !Number.isFinite(guess)) return 0;
  const difference = Math.abs(guess - correctAnswer);
  const accuracy = Math.max(0, 1 - difference / Math.max(Math.abs(correctAnswer), 1));
  return Math.round(accuracy * 1000);
}

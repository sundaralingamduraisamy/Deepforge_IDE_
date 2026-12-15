import type { Strategy } from './types';

export const STRATEGIES: { value: Strategy; label: string; short: string; hint: string }[] = [
  { value: 'balanced', label: 'Balanced', short: 'BAL', hint: 'Best quality per cost and speed' },
  { value: 'quality', label: 'Quality', short: 'QLT', hint: 'Strongest models, ignore cost' },
  { value: 'speed', label: 'Speed', short: 'SPD', hint: 'Fastest responding models' },
  { value: 'free', label: 'Free / OSS', short: 'OSS', hint: 'Only free and open-source models' },
];

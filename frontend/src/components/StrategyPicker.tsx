import { STRATEGIES } from '../lib/strategies';
import { useStudio } from '../store/studio';
import { Segmented } from './ui';

export default function StrategyPicker({ compact = false, id = 'strategy' }: { compact?: boolean; id?: string }) {
  const strategy = useStudio((s) => s.strategy);
  const setStrategy = useStudio((s) => s.setStrategy);
  const running = useStudio((s) => s.running);
  return <Segmented id={id} value={strategy} options={STRATEGIES} onChange={setStrategy} disabled={running} compact={compact} />;
}

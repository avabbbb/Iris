// 最后一条回复下面的「下一步」胶囊（2026-12-20，Raycast taste 余项）：2–3 个，点一下把这句话放进输入框。
import type { NextStepChip } from './agentNextSteps';
import '../../styles/agentDrawerTabs.css';

export function AgentNextStepChips({ chips, language = 'zho', onPick }: { chips: readonly NextStepChip[]; language?: 'en' | 'zho'; onPick: (chip: NextStepChip) => void }) {
  if (!chips.length) return null;
  return (
    <div className="agent-next-steps" role="group" aria-label={language === 'zho' ? '下一步' : 'Next steps'} data-testid="agent-next-steps">
      {chips.map(chip => (
        <button key={chip.id} type="button" className="agent-next-steps__chip" data-tip={chip.prompt} onClick={() => onPick(chip)} data-chip={chip.id}>
          {chip.label}
        </button>
      ))}
    </div>
  );
}

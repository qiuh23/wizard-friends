import { RULE_CHOICES } from '../rules-options.js';
import { useClockNow } from './store';
import { projectCountdown, type TableViewModel } from './view-model';
import type { RoomModel } from './types';

export function TimerSetting({value, disabled, practice, onChange}: {
  value: number; disabled?: boolean; practice?: boolean; onChange: (seconds: number) => void;
}) {
  return <label className="timer-setting">{practice ? '单人练习时限' : '预估与出牌时限'}
    <select name="turnSeconds" value={value} disabled={disabled} onChange={event => onChange(Number(event.currentTarget.value))}>
      {RULE_CHOICES.turnSeconds.map(seconds => <option key={seconds} value={seconds}>{seconds ? `${seconds} 秒` : '不限时'}</option>)}
    </select>
  </label>;
}

export function TurnCountdown({model, vm, compact = false}: {model: RoomModel; vm: TableViewModel; compact?: boolean}) {
  const now = useClockNow();
  const { freezeReason, actorName } = vm.interactionState;
  const countdown = projectCountdown(model, freezeReason, actorName, now);
  if (!countdown.visible) return null;
  if (compact) return <span>{countdown.text}</span>;
  return <span id="turn-countdown" role="timer" data-countdown-mode={countdown.mode}
    aria-label={countdown.label} className={countdown.urgent ? 'urgent' : undefined}>{countdown.text}</span>;
}

export function Deadline({id, deadline, paused}: {
  id: 'retention-countdown' | 'continuation-countdown' | 'trick-review-timer';
  deadline?: number | null; paused?: boolean;
}) {
  const now = useClockNow();
  const left = deadline == null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  if (id === 'trick-review-timer') return <small id={id} role="timer">{paused ? '已暂停' : `${left ?? '…'}s · 下一墩`}</small>;
  return <span id={id} role="timer">{id === 'continuation-countdown' ? `${left} 秒` :
    left ? `剩余 ${Math.floor(left / 3600)} 小时 ${Math.floor(left % 3600 / 60)} 分 ${left % 60} 秒` : '保留期限已到，等待服务器处理'}</span>;
}

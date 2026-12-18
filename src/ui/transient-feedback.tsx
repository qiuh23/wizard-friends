import { useEffect, useState } from 'react';
import { BANNER_MS, TRIGGER_MS, type Feedback, type Notice } from './feedback-events';

function TimedNotice({ notice, banner = false }: { notice: Notice; banner?: boolean }) {
  const [remaining] = useState(() => notice.expires - Date.now());
  const [visible, setVisible] = useState(remaining > 0);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), Math.max(0, notice.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [notice.expires]);
  const duration = banner ? BANNER_MS : TRIGGER_MS;
  return visible ? <div className={banner ? 'phase-slash-banner' : 'trigger-event'}
    style={{ animationDuration: duration + 'ms', animationDelay: (remaining - duration) + 'ms' }}>
    <span>{notice.text}</span>
  </div> : null;
}

export function TransientFeedback({ banner, feed }: Feedback) {
  return <>
    {banner && <TimedNotice key={banner.id} notice={banner} banner/>}
    <div className="trigger-event-feed" role="log" aria-label="牌桌动态">
      {feed.map(item => <TimedNotice key={item.id} notice={item}/>)}
    </div>
  </>;
}

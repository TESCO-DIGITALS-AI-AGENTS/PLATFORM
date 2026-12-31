import { Bell } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useApi } from './api';

/** Pages that change alerts call this, so that the number on the bell follows at once. */
export const alertsChanged = () => window.dispatchEvent(new Event('alerts-changed'));
export function AlertBell({ className }: { className: string }) {
  const a = useApi<{ unread: number }>('/alerts?count=1'), at = useLocation().pathname, n = a.data?.unread ?? 0, { reload } = a;
  useEffect(() => { const look = () => { if (!document.hidden) reload(); }, t = setInterval(look, 60e3); window.addEventListener('alerts-changed', look); document.addEventListener('visibilitychange', look); return () => { clearInterval(t); window.removeEventListener('alerts-changed', look); document.removeEventListener('visibilitychange', look); }; }, [reload]);
  useEffect(() => { reload(); }, [at, reload]);
  return <Link to="/monitoring" aria-label={n ? `${n} new alerts` : 'Alerts'} title={n ? `${n} new alerts` : 'Alerts'} className={`${className} relative`}><Bell size={18} />{n > 0 && <span className="absolute top-0.5 right-0 min-w-4 h-4 px-1 rounded-full bg-bad text-card text-[11px] leading-4 font-semibold text-center">{n > 99 ? '99+' : n}</span>}</Link>;
}

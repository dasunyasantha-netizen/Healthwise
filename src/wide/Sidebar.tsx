import { ArrowLeftRight, LogOut } from 'lucide-react';
import { User, ViewMode } from '../types';
import { COACH_TABS, TABS } from '../components/BottomNav';
import { Seg } from './ui';
import { Avatar } from '../components/Header';
import { launcherHomeUrl } from '../services/launchSource';

const BASE = (import.meta as any).env.BASE_URL as string;

// 88px icon rail on tablets, 256px sidebar on desktops (the width switch is in wide.css).
export default function Sidebar({ user, current, area, trainer, news, onArea, onChange, onLogout }: {
    user: User; current: ViewMode; area: 'health' | 'clients'; trainer: boolean; news: boolean; onArea: (a: 'health' | 'clients') => void; onChange: (v: ViewMode) => void; onLogout: () => void;
}) {
    return (
        <aside className="w-side">
            <div className="w-brand">
                <a href={launcherHomeUrl('pickiti')} title="Back to Pickiti" aria-label="Back to Pickiti" className="w-brand-pk">
                    <img src={`${BASE}pickiti-mark.png`} alt="" className="w-rail-only" width={40} height={40} />
                    <img src={`${BASE}pickiti-logo.png`} alt="" className="w-full-only" height={50} />
                </a>
                <span className="w-brand-line w-full-only" />
                <img src={`${BASE}icon-192.svg`} alt="HealthWise" width={40} height={40} className="w-brand-app" />
                <span className="w-brand-name w-full-only">HealthWise</span>
            </div>

            {trainer && (
                <>
                    <div className="w-full-only"><Seg className="c-mode" label="My health or my clients" value={area} onChange={onArea} options={[{ id: 'health', label: 'My health' }, { id: 'clients', label: 'My clients' }]} /></div>
                    <button className="c-swap w-rail-only" onClick={() => onArea(area === 'health' ? 'clients' : 'health')}
                        aria-label={area === 'health' ? 'Go to my clients' : 'Go to my health'}><ArrowLeftRight size={16} />{area === 'health' ? 'Clients' : 'Health'}</button>
                </>
            )}

            <nav className="w-nav" aria-label="Main">
                {(area === 'clients' ? COACH_TABS : TABS).map(t => {
                    const Icon = t.icon;
                    const active = current === t.id || (t.id === 'coach-clients' && current === 'coach-client');
                    return (
                        <button key={t.id} className={`w-nav-item${active ? ' on' : ''}`} aria-current={active ? 'page' : undefined}
                            onClick={() => onChange(t.id)}>
                            <Icon size={21} strokeWidth={active ? 2.3 : 2} />
                            <span>{t.label}</span>
                        </button>
                    );
                })}
            </nav>

            <div className="w-me">
                <button className={`c-me${['you', 'invite', 'support'].includes(current) ? ' on' : ''}`} onClick={() => onChange('you')} title="You" aria-label={news ? 'You, one invitation waiting' : 'You'}>
                <span style={{ position: 'relative', display: 'flex' }}><Avatar user={user} size={40} />{news && <span className="c-dot" />}</span>
                <div className="w-me-text w-full-only">
                    <div className="w-me-name">{user.name}</div>
                    {user.email && <div className="w-me-sub">{user.email}</div>}
                </div>
                </button>
                <button className="w-iconbtn plain" onClick={onLogout} title="Sign out" aria-label="Sign out"><LogOut size={18} /></button>
            </div>
        </aside>
    );
}

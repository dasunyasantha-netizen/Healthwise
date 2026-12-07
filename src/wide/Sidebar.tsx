import { LogOut } from 'lucide-react';
import { User, ViewMode } from '../types';
import { TABS } from '../components/BottomNav';
import { Avatar } from '../components/Header';
import { launcherHomeUrl } from '../services/launchSource';

const BASE = (import.meta as any).env.BASE_URL as string;

// 88px icon rail on tablets, 256px sidebar on desktops (the width switch is in wide.css).
export default function Sidebar({ user, current, onChange, onLogout }: {
    user: User; current: ViewMode; onChange: (v: ViewMode) => void; onLogout: () => void;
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

            <nav className="w-nav" aria-label="Main">
                {TABS.map(t => {
                    const Icon = t.icon;
                    const active = current === t.id;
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
                <Avatar user={user} size={40} />
                <div className="w-me-text w-full-only">
                    <div className="w-me-name">{user.name}</div>
                    {user.email && <div className="w-me-sub">{user.email}</div>}
                </div>
                <button className="w-iconbtn plain" onClick={onLogout} title="Sign out" aria-label="Sign out"><LogOut size={18} /></button>
            </div>
        </aside>
    );
}

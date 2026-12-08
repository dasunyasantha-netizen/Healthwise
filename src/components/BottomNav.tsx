import { LayoutDashboard, Dumbbell, UtensilsCrossed, Flame, Ruler, CalendarDays, Sun, Users, ClipboardList, CirclePlay } from 'lucide-react';
import { ViewMode } from '../types';

export const TABS: { id: ViewMode; label: string; icon: React.ElementType }[] = [
    { id: 'dashboard',    label: 'Home',      icon: LayoutDashboard },
    { id: 'workouts',     label: 'Workouts',  icon: Dumbbell },
    { id: 'meals',        label: 'Meals',     icon: UtensilsCrossed },
    { id: 'habits',       label: 'Streaks',   icon: Flame },
    { id: 'measurements', label: 'Body',      icon: Ruler },
    { id: 'calendar',     label: 'Calendar',  icon: CalendarDays },
];

export const COACH_TABS: typeof TABS = [
    { id: 'coach-today',   label: 'Today',   icon: Sun },
    { id: 'coach-calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'coach-clients', label: 'Clients', icon: Users },
    { id: 'coach-plans',   label: 'Plans',   icon: ClipboardList },
    { id: 'coach-videos',  label: 'Videos',  icon: CirclePlay },
];

interface Props {
    tabs?: typeof TABS;
    current: ViewMode;
    requests?: number;   // session requests waiting for the trainer
    onChange: (v: ViewMode) => void;
}

export default function BottomNav({ tabs = TABS, current, requests = 0, onChange }: Props) {
    return (
        <nav className="bottom-nav">
            {tabs.map(tab => {
                const Icon = tab.icon;
                const active = current === tab.id;
                return (
                    <button
                        key={tab.id}
                        className={`bottom-nav-item${active ? ' active' : ''}`}
                        onClick={() => onChange(tab.id)}
                    >
                        <span className="nav-icon-wrap">
                            <Icon size={20} strokeWidth={active ? 2.5 : 2} />
                            {tab.id === 'coach-calendar' && requests > 0 && <em className="c-count" aria-label={`${requests} waiting`}>{requests}</em>}
                        </span>
                        {tab.label}
                    </button>
                );
            })}
        </nav>
    );
}

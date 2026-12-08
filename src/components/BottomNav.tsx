import { LayoutDashboard, Dumbbell, UtensilsCrossed, Flame, Ruler, CalendarDays, Sun, Users, ClipboardList, CirclePlay, Banknote } from 'lucide-react';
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
    { id: 'coach-payments', label: 'Payments', icon: Banknote },
];

export type Counts = Partial<Record<ViewMode, number>>;
export const Count = ({ n = 0 }: { n?: number }) => (n > 0 ? <em className="c-count" aria-label={`${n} waiting`}>{n}</em> : null);

interface Props {
    tabs?: typeof TABS;
    current: ViewMode;
    counts?: Counts;   // what waits for the trainer
    onChange: (v: ViewMode) => void;
}

export default function BottomNav({ tabs = TABS, current, counts, onChange }: Props) {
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
                            <Count n={counts?.[tab.id]} />
                        </span>
                        {tab.label}
                    </button>
                );
            })}
        </nav>
    );
}

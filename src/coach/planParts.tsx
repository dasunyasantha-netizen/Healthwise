import { format, isSameYear, parseISO } from 'date-fns';
import { Apple, Brain, Coffee, Dumbbell, PersonStanding, Soup, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import type { WorkoutPlan } from '../types';
import { plural, Tone } from '../wide/ui';

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type Kind = 'workout' | 'meals' | 'video';
export type VideoKind = 'workout' | 'stretch' | 'meditation';
export type MealType = 'breakfast' | 'lunch' | 'snack' | 'dinner';

export interface Meal { weekday: number; mealType: MealType; food: string; calories: number | null }
export interface MealPlan { id: string; name: string; note: string | null; calories: number | null; protein: number | null; carbs: number | null; fat: number | null; meals: Meal[]; clients: number }
export interface TrainerVideo { id: string; youtubeId: string; title: string; kind: VideoKind; minutes: number | null; note: string | null; clients: number }
export interface PlanItem { kind: Kind; refId: string; title: string; videoKind: VideoKind | null; days: number[]; time: string | null }
export interface SentPlan { id: string; clientId: string; clientName: string; startDate: string; endDate: string; items: PlanItem[]; due: number; done: number }
export interface Library { workouts: (WorkoutPlan & { clients: number })[]; mealPlans: MealPlan[]; videos: TrainerVideo[]; plans: SentPlan[] }

/** One thing on one day of my plan. */
export interface Task {
    key: string; itemId: string; kind: 'workout' | 'meal' | 'video'; date: string; title: string; time: string | null; note: string | null; done: boolean; logged: boolean;
    workoutPlanId?: string; mealType?: MealType; calories?: number | null;
    video?: { youtubeId: string; kind: VideoKind; minutes: number | null; note: string | null }; feeling?: Feeling | null; trainerName: string;
}
export interface MyPlan { from: string; plans: { id: string; trainerName: string; startDate: string; endDate: string }[]; tasks: Task[]; workouts: WorkoutPlan[] }
export type Feeling = 'tense' | 'okay' | 'calm';

// ─── LOOKS ───────────────────────────────────────────────────────────────────

export const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEK_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const MEAL: Record<MealType, { label: string; icon: LucideIcon }> = {
    breakfast: { label: 'Breakfast', icon: Coffee }, lunch: { label: 'Lunch', icon: UtensilsCrossed }, snack: { label: 'Snack', icon: Apple }, dinner: { label: 'Dinner', icon: Soup },
};
export const MEAL_TYPES = Object.keys(MEAL) as MealType[];

export const VIDEO: Record<VideoKind, { label: string; icon: LucideIcon; tone: Tone; color: string }> = {
    workout: { label: 'Workout', icon: Dumbbell, tone: 'red', color: '#B3322B' },
    stretch: { label: 'Stretch', icon: PersonStanding, tone: 'green', color: '#176B55' },
    meditation: { label: 'Meditation', icon: Brain, tone: 'blue', color: '#3D6FB0' },
};

/** Icon, colours and name for a plan row. */
export function look(kind: Kind, videoKind?: VideoKind | null): { label: string; icon: LucideIcon; tone: Tone; color: string } {
    if (kind === 'meals') return { label: 'Meal plan', icon: UtensilsCrossed, tone: 'amber', color: '#8A5A0C' };
    if (kind === 'workout') return VIDEO.workout;
    const v = VIDEO[videoKind ?? 'workout'];
    return { ...v, label: `${v.label} video` };
}

export const dayMonth = (date: string) => format(parseISO(date), isSameYear(parseISO(date), new Date()) ? 'd MMM' : 'd MMM yyyy');
export const youtubeUrl = (id: string) => `https://youtu.be/${id}`;

/** "Every day", "Weekdays", "Mon to Sat", "Mon, Wed, Fri" */
export const daysText = (days: number[]) => (days.length === 7 ? 'Every day' : days.join() === '1,2,3,4,5' ? 'Weekdays' : days.length > 2 && days[days.length - 1] - days[0] === days.length - 1 ? `${WEEK[days[0] - 1]} to ${WEEK[days[days.length - 1] - 1]}` : days.map(d => WEEK[d - 1]).join(', ') || 'No days yet');

/** "2 workouts, a meal plan and 1 video" */
export function planText(items: PlanItem[]): string {
    const n = (k: Kind) => items.filter(i => i.kind === k).length;
    return [n('workout') && plural(n('workout'), 'workout'), n('meals') && (n('meals') === 1 ? 'meal plan' : plural(n('meals'), 'meal plan')), n('video') && plural(n('video'), 'video')].filter(Boolean).join(', ');
}

/** Most common total across the days that have numbers. */
export function kcalText(p: MealPlan): string {
    const days = WEEK.map((_, i) => p.meals.filter(m => m.weekday === i + 1).reduce((n, m) => n + (m.calories || 0), 0)).filter(Boolean);
    const avg = p.calories || (days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length / 10) * 10 : 0);
    return avg ? `About ${avg.toLocaleString()} kcal a day` : plural(p.meals.length, 'meal');
}

export function DayPicker({ value, onChange, color, label }: { value: number[]; onChange: (v: number[]) => void; color: string; label: string }) {
    return (
        <div className="p-days" role="group" aria-label={`Days for ${label}`}>
            {WEEK.map((d, i) => {
                const on = value.includes(i + 1);
                return <button type="button" key={d} aria-pressed={on} aria-label={WEEK_LONG[i]} style={on ? { background: color, borderColor: color, color: '#fff' } : undefined}
                    onClick={() => onChange(on ? value.filter(x => x !== i + 1) : [...value, i + 1].sort())}>{d}</button>;
            })}
        </div>
    );
}

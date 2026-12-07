import { format } from 'date-fns';
import { api } from '../services/api';
import { WorkoutPlan, WorkoutSession } from '../types';

/** Opens a new workout for today with every exercise from the plan in it. */
export async function startWorkout(plan: WorkoutPlan): Promise<WorkoutSession> {
    const session = await api.workouts.sessions.create({ workoutPlanId: plan.id, date: format(new Date(), 'yyyy-MM-dd') });
    const full = { ...session, exerciseLogs: [] as any[], workoutPlan: { name: plan.name } };
    for (const pe of plan.exercises) {
        const log = await api.workouts.sessions.addLog(session.id, { exerciseId: pe.exerciseId, orderIndex: pe.orderIndex });
        full.exerciseLogs.push({ ...log, exercise: pe.exercise, sets: [] });
    }
    return full as WorkoutSession;
}

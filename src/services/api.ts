import { format } from 'date-fns';
import { requireSharedSignIn } from './sharedAuth';
import { leaveSupport } from './supportAccess';

export const getBaseUrl = () => {
    if (typeof window === 'undefined') return '';
    const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    return isLocal ? 'http://localhost:4500/api' : '/healthwise-api/api';
};

const getToken = () => localStorage.getItem('healthwise_token');

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = getToken();
    const res = await fetch(`${getBaseUrl()}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });

    // A support visit that ran out goes back to the superuser's own account
    if (res.status === 401 && token && !leaveSupport()) requireSharedSignIn();
    if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Request failed' }));
        throw Object.assign(new Error(err.error || `HTTP ${res.status}`), { clash: err.clash === true, status: res.status });
    }

    return res.json();
}

const get  = <T>(path: string) => request<T>('GET', path);
const post = <T>(path: string, body: unknown) => request<T>('POST', path, body);
const put  = <T>(path: string, body: unknown) => request<T>('PUT', path, body);
const del  = <T>(path: string) => request<T>('DELETE', path);

export const api = {
    auth: {
        ssoLogin: (data: { token: string; phone?: string; email?: string; name?: string }) =>
            post<{ token: string; user: any }>('/auth/sso-login', data),
    },

    user: {
        profile: () => get<any>('/user/profile'),
    },

    dashboard: {
        get: () => get<any>('/dashboard'),
        weekly: () => get<any>('/dashboard/weekly'),
    },

    exercises: {
        list: (params?: { category?: string; search?: string }) => {
            const qs = params ? '?' + new URLSearchParams(params as any).toString() : '';
            return get<any[]>(`/exercises${qs}`);
        },
        get:    (id: string)   => get<any>(`/exercises/${id}`),
        create: (data: unknown) => post<any>('/exercises', data),
        update: (id: string, data: unknown) => put<any>(`/exercises/${id}`, data),
        delete: (id: string)   => del<any>(`/exercises/${id}`),
        notes: {
            list:   (id: string)                    => get<any[]>(`/exercises/${id}/notes`),
            create: (id: string, data: unknown)     => post<any>(`/exercises/${id}/notes`, data),
            delete: (id: string, noteId: string)    => del<any>(`/exercises/${id}/notes/${noteId}`),
        },
    },

    workouts: {
        plans: {
            list:      ()              => get<any[]>('/workouts/plans'),
            get:       (id: string)    => get<any>(`/workouts/plans/${id}`),
            create:    (data: unknown) => post<any>('/workouts/plans', data),
            update:    (id: string, data: unknown) => put<any>(`/workouts/plans/${id}`, data),
            delete:    (id: string)    => del<any>(`/workouts/plans/${id}`),
            duplicate: (id: string, data: unknown) => post<any>(`/workouts/plans/${id}/duplicate`, data),
        },
        sessions: {
            list:       ()              => get<any[]>('/workouts/sessions'),
            byDate:     (date: string)  => get<any[]>(`/workouts/sessions/date/${date}`),
            create:     (data: unknown) => post<any>('/workouts/sessions', data),
            update:     (id: string, data: unknown) => put<any>(`/workouts/sessions/${id}`, data),
            complete:   (id: string)    => post<any>(`/workouts/sessions/${id}/complete`, {}),
            delete:     (id: string)    => del<any>(`/workouts/sessions/${id}`),
            addLog:     (id: string, data: unknown) => post<any>(`/workouts/sessions/${id}/exercise-logs`, data),
        },
        exerciseLogs: {
            update: (id: string, data: unknown) => put<any>(`/workouts/exercise-logs/${id}`, data),
            addSet: (id: string, data: unknown) => post<any>(`/workouts/exercise-logs/${id}/sets`, data),
        },
        setLogs: {
            update: (id: string, data: unknown) => put<any>(`/workouts/set-logs/${id}`, data),
            delete: (id: string) => del<any>(`/workouts/set-logs/${id}`),
        },
        history: (exerciseId: string) => get<any[]>(`/workouts/history/${exerciseId}`),
    },

    meals: {
        list:     ()              => get<any[]>('/meals'),
        byDate:   (date: string)  => get<any[]>(`/meals/date/${date}`),
        create:   (data: unknown) => post<any>('/meals', data),
        update:   (id: string, data: unknown) => put<any>(`/meals/${id}`, data),
        delete:   (id: string)    => del<any>(`/meals/${id}`),
    },

    fasting: {
        list:   ()              => get<any[]>('/fasting'),
        active: ()              => get<any>('/fasting/active'),
        start:  (data: unknown) => post<any>('/fasting/start', data),
        end:    (id: string)    => post<any>(`/fasting/${id}/end`, {}),
        cancel: (id: string)    => post<any>(`/fasting/${id}/cancel`, {}),
        delete: (id: string)    => del<any>(`/fasting/${id}`),
    },

    habits: {
        list:       ()              => get<any[]>('/habits'),
        byDate:     (date: string)  => get<any[]>(`/habits/date/${date}`),
        create:     (data: unknown) => post<any>('/habits', data),
        update:     (id: string, data: unknown) => put<any>(`/habits/${id}`, data),
        delete:     (id: string)    => del<any>(`/habits/${id}`),
        complete:   (id: string, data: unknown) => post<any>(`/habits/${id}/complete`, data),
        uncomplete: (id: string, data: unknown) => post<any>(`/habits/${id}/uncomplete`, data),
        stats:      (id: string)    => get<any>(`/habits/${id}/stats`),
    },

    measurements: {
        list:   ()              => get<any[]>('/measurements'),
        latest: ()              => get<any>('/measurements/latest'),
        trends: ()              => get<any[]>('/measurements/trends'),
        create: (data: unknown) => post<any>('/measurements', data),
        update: (id: string, data: unknown) => put<any>(`/measurements/${id}`, data),
        delete: (id: string)    => del<any>(`/measurements/${id}`),
    },

    coaching: {
        get:          ()              => get<any>('/coaching'),
        saveTrainer:  (data: unknown) => put<any>('/coaching/trainer', data),
        stopTraining: ()              => del<any>('/coaching/trainer'),
        people:       (q: string)     => get<any[]>(`/coaching/people?q=${encodeURIComponent(q)}`),
        clients:      (today: string) => get<any>(`/coaching/clients?today=${today}`),
        client:       (id: string, today: string) => get<any>(`/coaching/clients/${id}?today=${today}`),
        invite:       (data: unknown) => post<any>('/coaching/clients', data),
        updateClient: (id: string, data: unknown) => put<any>(`/coaching/clients/${id}`, data),
        removeClient: (id: string)    => del<any>(`/coaching/clients/${id}`),
        remind:       (id: string)    => post<any>(`/coaching/clients/${id}/remind`, {}),
        addNote:      (id: string, text: string)   => post<any>(`/coaching/clients/${id}/notes`, { text }),
        deleteNote:   (id: string, noteId: string) => del<any>(`/coaching/clients/${id}/notes/${noteId}`),
        accept:       (id: string, shares: unknown) => post<any>(`/coaching/trainers/${id}/accept`, { shares }),
        decline:      (id: string)    => post<any>(`/coaching/trainers/${id}/decline`, {}),
        shares:       (id: string, shares: unknown) => put<any>(`/coaching/trainers/${id}/shares`, { shares }),
        library:      (today: string) => get<any>(`/coaching/library?today=${today}`),
        addVideo:     (data: unknown) => post<any>('/coaching/videos', data),
        updateVideo:  (id: string, data: unknown) => put<any>(`/coaching/videos/${id}`, data),
        deleteVideo:  (id: string)    => del<any>(`/coaching/videos/${id}`),
        addMealPlan:  (data: unknown) => post<any>('/coaching/meal-plans', data),
        updateMealPlan: (id: string, data: unknown) => put<any>(`/coaching/meal-plans/${id}`, data),
        deleteMealPlan: (id: string)  => del<any>(`/coaching/meal-plans/${id}`),
        sendPlan:     (data: unknown) => post<any>('/coaching/plans', data),
        updatePlan:   (id: string, data: unknown) => put<any>(`/coaching/plans/${id}`, data),
        stopPlan:     (id: string)    => del<any>(`/coaching/plans/${id}`),
        progress:     (id: string, today: string) => get<any>(`/coaching/clients/${id}/progress?today=${today}`),
        myPlan:       (date: string, today: string) => get<any>(`/coaching/plan?date=${date}&today=${today}`),
        tick:         (data: unknown) => post<any>('/coaching/plan/ticks', data),
        leave:        (id: string)    => del<any>(`/coaching/trainers/${id}`),
        sessions:     (from: string, days: number) => get<any>(`/coaching/sessions?from=${from}&days=${days}`),
        addSession:   (data: unknown) => post<any>('/coaching/sessions', data),
        changeSession: (id: string, data: unknown) => put<any>(`/coaching/sessions/${id}`, data),
        dropSession:  (id: string, later = false) => del<any>(`/coaching/sessions/${id}${later ? '?later=1' : ''}`),
        acceptSession: (id: string, anyway: boolean) => post<any>(`/coaching/sessions/${id}/accept`, { anyway }),
        offerTime:    (id: string, data: unknown) => post<any>(`/coaching/sessions/${id}/offer`, data),
        saveHours:    (data: unknown) => put<any>('/coaching/sessions/hours', data),
        setDayOff:    (date: string, off: boolean) => put<any>('/coaching/sessions/day-off', { date, off }),
        mySessions:   ()              => get<any>('/coaching/my-sessions'),
        acceptMySession: (id: string) => post<any>(`/coaching/my-sessions/${id}/accept`, {}),
        cancelMySession: (id: string) => del<any>(`/coaching/my-sessions/${id}`),
        slots:        (trainerId: string) => get<any>(`/coaching/trainers/${trainerId}/slots`),
        askForSession: (trainerId: string, data: unknown) => post<any>(`/coaching/trainers/${trainerId}/sessions`, data),
        payments:     (month: string) => get<any>(`/coaching/payments?month=${month}`),
        savePayee:    (data: unknown) => put<any>('/coaching/payments/payee', data),
        payFee:       (slip: string)  => post<any>('/coaching/payments/fee', { slip }),
        markPaid:     (monthId: string, data: unknown) => post<any>(`/coaching/payments/months/${monthId}/mark`, data),
        changeMonth:  (monthId: string, amount: string) => put<any>(`/coaching/payments/months/${monthId}`, { amount }),
        remindPayment: (monthId: string) => post<any>(`/coaching/payments/months/${monthId}/remind`, {}),
        answerPayment: (id: string, data: unknown) => post<any>(`/coaching/payments/${id}/answer`, data),
        undoPayment:  (id: string)    => del<any>(`/coaching/payments/${id}`),
        slip:         (id: string)    => get<any>(`/coaching/slips/${id}`),
        myPayments:   ()              => get<any>('/coaching/my-payments'),
        sendPayment:  (monthId: string, data: unknown) => post<any>(`/coaching/my-payments/${monthId}`, data),
        withdrawPayment: (id: string) => del<any>(`/coaching/my-payments/${id}`),
        liveChoices:  (clientId: string) => get<any>(`/coaching/live/choices/${clientId}`),
        startLive:    (data: unknown) => post<any>('/coaching/live', data),
        live:         (id: string)    => get<any>(`/coaching/live/${id}`),
        endLive:      (id: string)    => post<any>(`/coaching/live/${id}/end`, {}),
        dropLive:     (id: string)    => del<any>(`/coaching/live/${id}`),
        addLiveExercise: (id: string, exerciseId: string) => post<any>(`/coaching/live/${id}/exercises`, { exerciseId }),
        dropLiveExercise: (id: string, logId: string) => del<any>(`/coaching/live/${id}/exercises/${logId}`),
        noteLive:     (id: string, logId: string, note: string) => put<any>(`/coaching/live/${id}/exercises/${logId}/note`, { note }),
        saveLiveSet:  (id: string, setId: string, data: unknown) => put<any>(`/coaching/live/${id}/sets/${setId}`, data),
        dropLiveSet:  (id: string, setId: string) => del<any>(`/coaching/live/${id}/sets/${setId}`),
    },

    support: {
        users: () => get<any[]>('/support/users'),
        fees: () => get<any>('/support/fees'),
        savePayee: (data: unknown) => put<any>('/support/fees/payee', data),
        feeSlip: (id: string) => get<any>(`/support/fees/${id}/slip`),
        answerFee: (id: string, data: unknown) => post<any>(`/support/fees/${id}/answer`, data),
    },

    calendar: {
        month: (year: number, month: number) => get<any>(`/calendar/month?year=${year}&month=${month}&today=${format(new Date(), 'yyyy-MM-dd')}`),
        day:   (date: string) => get<any>(`/calendar/day/${date}?today=${format(new Date(), 'yyyy-MM-dd')}`),
    },
};

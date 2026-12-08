import { NextFunction, Request, Response, Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware';
import * as coach from '../controllers/coachController';
import * as live from '../controllers/liveController';
import * as plan from '../controllers/planController';
import * as payment from '../controllers/paymentController';
import * as session from '../controllers/sessionController';

const router = Router();

/** Express 4 doesn't catch rejected promises, so a database hiccup would leave the app waiting. */
const run = (handler: (req: any, res: Response, next: NextFunction) => unknown) => async (req: Request, res: Response, next: NextFunction) => {
    try { await handler(req, res, next); } catch (error) {
        console.error('Coaching error:', error);
        if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
};

router.use(run(authenticateToken));
router.get('/', run(coach.getCoaching));

// Trainer
router.put('/trainer', run(coach.saveTrainer));
router.delete('/trainer', run(coach.stopTraining));
router.use(['/people', '/clients', '/library', '/videos', '/meal-plans', '/plans', '/sessions', '/payments', '/live'], run(coach.requireTrainer));
router.get('/people', run(coach.searchPeople));
router.get('/clients', run(coach.listClients));
router.post('/clients', run(coach.inviteClient));
router.get('/clients/:id', run(coach.getClient));
router.put('/clients/:id', run(coach.updateClient));
router.delete('/clients/:id', run(coach.removeClient));
router.post('/clients/:id/remind', run(coach.remindClient));
router.post('/clients/:id/notes', run(coach.addNote));
router.delete('/clients/:id/notes/:noteId', run(coach.deleteNote));
router.get('/clients/:id/progress', run(plan.clientProgress));
router.get('/library', run(plan.getLibrary));
router.post('/videos', run(plan.addVideo));
router.put('/videos/:id', run(plan.updateVideo));
router.delete('/videos/:id', run(plan.deleteVideo));
router.post('/meal-plans', run(plan.addMealPlan));
router.put('/meal-plans/:id', run(plan.updateMealPlan));
router.delete('/meal-plans/:id', run(plan.deleteMealPlan));
router.post('/plans', run(plan.sendPlan));
router.put('/plans/:id', run(plan.updatePlan));
router.delete('/plans/:id', run(plan.stopPlan));
router.get('/sessions', run(session.listSessions));
router.post('/sessions', run(session.addSession));
router.put('/sessions/hours', run(session.saveHours));
router.put('/sessions/day-off', run(session.setDayOff));
router.put('/sessions/:id', run(session.changeSession));
router.delete('/sessions/:id', run(session.dropSession));
router.post('/sessions/:id/accept', run(session.acceptRequest));
router.post('/sessions/:id/offer', run(session.offerTime));
router.get('/payments', run(payment.listPayments));
router.put('/payments/payee', run(payment.savePayee));
router.post('/payments/fee', run(payment.payFee));
router.put('/payments/months/:id', run(payment.changeMonth));
router.post('/payments/months/:id/mark', run(payment.markPaid));
router.post('/payments/months/:id/remind', run(payment.remindPayment));
router.post('/payments/:id/answer', run(payment.answerPayment));
router.delete('/payments/:id', run(payment.undoPayment));
router.get('/live/choices/:id', run(live.liveChoices));
router.post('/live', run(live.startLive));
router.get('/live/:id', run(live.getLive));
router.delete('/live/:id', run(live.dropLive));
router.post('/live/:id/end', run(live.endLive));
router.post('/live/:id/exercises', run(live.addLiveExercise));
router.delete('/live/:id/exercises/:logId', run(live.dropLiveExercise));
router.put('/live/:id/exercises/:logId/note', run(live.noteLive));
router.put('/live/:id/sets/:setId', run(live.saveLiveSet));
router.delete('/live/:id/sets/:setId', run(live.dropLiveSet));

// Client
router.get('/slips/:id', run(payment.getSlip));
router.get('/my-payments', run(payment.myPayments));
router.post('/my-payments/:id', run(payment.sendPayment));
router.delete('/my-payments/:id', run(payment.withdrawPayment));
router.get('/my-sessions', run(session.mySessions));
router.post('/my-sessions/:id/accept', run(session.acceptOffer));
router.delete('/my-sessions/:id', run(session.cancelMine));
router.get('/trainers/:id/slots', run(session.getSlots));
router.post('/trainers/:id/sessions', run(session.askForSession));
router.get('/plan', run(plan.getMyPlan));
router.post('/plan/ticks', run(plan.tickTask));
router.post('/trainers/:id/accept', run(coach.acceptInvite));
router.post('/trainers/:id/decline', run(coach.declineInvite));
router.put('/trainers/:id/shares', run(coach.updateShares));
router.delete('/trainers/:id', run(coach.leaveTrainer));

export default router;

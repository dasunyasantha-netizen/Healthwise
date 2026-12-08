import { NextFunction, Request, Response, Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware';
import * as coach from '../controllers/coachController';
import * as plan from '../controllers/planController';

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
router.use(['/people', '/clients', '/library', '/videos', '/meal-plans', '/plans'], run(coach.requireTrainer));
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

// Client
router.get('/plan', run(plan.getMyPlan));
router.post('/plan/ticks', run(plan.tickTask));
router.post('/trainers/:id/accept', run(coach.acceptInvite));
router.post('/trainers/:id/decline', run(coach.declineInvite));
router.put('/trainers/:id/shares', run(coach.updateShares));
router.delete('/trainers/:id', run(coach.leaveTrainer));

export default router;

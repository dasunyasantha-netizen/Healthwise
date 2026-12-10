import { Router } from 'express';
import { ssoLogin, syswiseExchange } from '../controllers/authController';

const router = Router();
router.post('/sso-login', ssoLogin);
router.post('/syswise/exchange', syswiseExchange);
export default router;

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import exerciseRoutes from './routes/exerciseRoutes';
import workoutRoutes from './routes/workoutRoutes';
import mealRoutes from './routes/mealRoutes';
import fastingRoutes from './routes/fastingRoutes';
import habitRoutes from './routes/habitRoutes';
import measurementRoutes from './routes/measurementRoutes';
import calendarRoutes from './routes/calendarRoutes';
import dashboardRoutes from './routes/dashboardRoutes';
import coachRoutes from './routes/coachRoutes';
import supportRoutes from './routes/supportRoutes';
import syswiseRoutes from './routes/syswiseRoutes';
import { blockReadOnlyPreviewWrites } from './middleware/authMiddleware';

const app = express();
const PORT = process.env.PORT || 4500;

// SEC A2: explicit CORS allowlist instead of wide-open cors(). Override with CORS_ORIGINS.
const allowedOrigins = (process.env.CORS_ORIGINS
  || 'https://syswise.lk,https://www.syswise.lk,http://localhost:3100,http://localhost:3700,http://127.0.0.1:3700')
  .split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors({
  origin: (origin, cb) => (!origin || allowedOrigins.includes(origin)) ? cb(null, true) : cb(new Error('Not allowed by CORS')),
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(blockReadOnlyPreviewWrites);

app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/exercises', exerciseRoutes);
app.use('/api/workouts', workoutRoutes);
app.use('/api/meals', mealRoutes);
app.use('/api/fasting', fastingRoutes);
app.use('/api/habits', habitRoutes);
app.use('/api/measurements', measurementRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/coaching', coachRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/syswise', syswiseRoutes);

app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'healthwise', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
    console.log(`HealthWise API running on port ${PORT}`);
});

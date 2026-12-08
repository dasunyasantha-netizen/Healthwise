import { Response } from 'express';
import { AuthRequest } from '../middleware/authMiddleware';
import prisma from '../prisma';
import { differenceInDays, parseISO } from 'date-fns';
import { day, int, num, orNull, pick, text } from '../lib/fields';

// Height is kept on the person's settings, not on the measurement
const FIELDS = {
    date: day, height: orNull(num), weight: orNull(num), waist: orNull(num), chest: orNull(num), hip: orNull(num), neck: orNull(num),
    leftArm: orNull(num), rightArm: orNull(num), leftThigh: orNull(num), rightThigh: orNull(num), bodyFatPercentage: orNull(num), bmi: orNull(num),
    restingHeartRate: orNull(int), systolicBp: orNull(int), diastolicBp: orNull(int),
    spo2: orNull(num), bodyTemperature: orNull(num), fastingGlucose: orNull(num), notes: orNull(text),
};

export const getMeasurements = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.userId;
    const measurements = await prisma.healthMeasurement.findMany({
        where: { userId },
        orderBy: { date: 'desc' }
    });
    res.json(measurements);
};

export const getLatestMeasurement = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.userId;
    const measurement = await prisma.healthMeasurement.findFirst({
        where: { userId },
        orderBy: { date: 'desc' }
    });

    if (!measurement) {
        res.json({ measurement: null, status: 'none', message: 'Add your first measurement' });
        return;
    }

    const today = new Date();
    const measurementDate = parseISO(measurement.date);
    const daysSince = differenceInDays(today, measurementDate);
    const dueIn = 14 - daysSince;

    res.json({
        measurement,
        daysSince,
        status: daysSince >= 14 ? 'overdue' : 'ok',
        dueIn: dueIn > 0 ? dueIn : 0,
        overdueDays: daysSince >= 14 ? daysSince - 14 : 0,
        message: daysSince >= 14
            ? `Measurement update overdue by ${daysSince - 14} day${daysSince - 14 !== 1 ? 's' : ''}`
            : `Next measurement due in ${dueIn} day${dueIn !== 1 ? 's' : ''}`
    });
};

export const createMeasurement = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.userId;
    const fields = pick(res, req.body, FIELDS, ['date']);
    if (!fields) return;
    const { height, ...data } = fields;

    // Auto-calculate BMI if weight and height are available
    if (data.weight && !data.bmi) {
        const settings = await prisma.settings.findUnique({ where: { userId } });
        const heightCm = height || settings?.height;
        if (heightCm) {
            const heightM = heightCm / 100;
            data.bmi = parseFloat((data.weight / (heightM * heightM)).toFixed(1));
        }
    }

    // Store height on settings if provided
    if (height) {
        await prisma.settings.upsert({
            where: { userId },
            update: { height },
            create: { userId, height },
        });
    }

    const measurement = await prisma.healthMeasurement.create({
        data: { ...data, userId }
    });
    res.status(201).json(measurement);
};

export const updateMeasurement = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.userId;
    const existing = await prisma.healthMeasurement.findFirst({ where: { id: req.params.id, userId } });
    if (!existing) { res.status(404).json({ error: 'Measurement not found' }); return; }
    const fields = pick(res, req.body, FIELDS);
    if (!fields) return;
    const { height, ...data } = fields;
    if (height) {
        await prisma.settings.upsert({
            where: { userId },
            update: { height },
            create: { userId, height },
        });
    }
    const measurement = await prisma.healthMeasurement.update({ where: { id: req.params.id }, data });
    res.json(measurement);
};

export const deleteMeasurement = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.userId;
    const existing = await prisma.healthMeasurement.findFirst({ where: { id: req.params.id, userId } });
    if (!existing) { res.status(404).json({ error: 'Measurement not found' }); return; }
    await prisma.healthMeasurement.delete({ where: { id: req.params.id } });
    res.json({ success: true });
};

export const getMeasurementTrends = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.userId;
    const measurements = await prisma.healthMeasurement.findMany({
        where: { userId },
        orderBy: { date: 'asc' },
        take: 50
    });
    res.json(measurements);
};

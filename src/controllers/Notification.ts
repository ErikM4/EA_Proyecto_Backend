import { NextFunction, Request, Response } from 'express';
import NotificationService from '../services/NotificationService';

// Devuelve las notificaciones del usuario autenticado ordenadas por fecha descendente y el total de no leídas
const readMyNotifications = async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
        return res.status(401).json({ message: 'Falta el token' });
    }

    try {
        const limit = req.query.limit !== undefined ? Number(req.query.limit) : 50;
        const result = await NotificationService.getUserNotifications(req.user.id, limit);
        return res.status(200).json(result);
    } catch (error) {
        return next(error);
    }
};

// Marca una notificación individual del usuario autenticado como leída
const markNotificationAsRead = async (req: Request<{ notificationId: string }>, res: Response, next: NextFunction) => {
    if (!req.user) {
        return res.status(401).json({ message: 'Falta el token' });
    }

    try {
        const result = await NotificationService.markAsRead(req.params.notificationId, req.user.id);
        if (!result) {
            return res.status(404).json({ message: 'Notificación no encontrada' });
        }
        return res.status(200).json(result);
    } catch (error) {
        return next(error);
    }
};

// Marca todas las notificaciones del usuario autenticado como leídas
const markAllNotificationsAsRead = async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
        return res.status(401).json({ message: 'Falta el token' });
    }

    try {
        const result = await NotificationService.markAllAsRead(req.user.id);
        return res.status(200).json(result);
    } catch (error) {
        return next(error);
    }
};

export default {
    readMyNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead
};

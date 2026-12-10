import mongoose from 'mongoose';
import Notification, { INotification, NotificationType } from '../models/Notification';
import User from '../models/User';
import { IActivityModel } from '../models/Activity';

export interface CreateNotificationInput {
    recipientId: mongoose.Types.ObjectId | string;
    type: NotificationType;
    title: string;
    message: string;
    relatedActivityId?: mongoose.Types.ObjectId | string;
    actorId?: mongoose.Types.ObjectId | string;
}

const EARTH_RADIUS_KM = 6371;
const DEFAULT_USER_RADIUS_KM = 10;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

// Calcula la distancia en kilómetros entre dos puntos GeoJSON [longitud, latitud]
export const haversineDistanceKm = (coordsA: [number, number], coordsB: [number, number]): number => {
    const [lon1, lat1] = coordsA;
    const [lon2, lat2] = coordsB;

    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return EARTH_RADIUS_KM * c;
};

export const createNotification = async (input: CreateNotificationInput) => {
    const notification = new Notification({
        recipientId: input.recipientId,
        type: input.type,
        title: input.title,
        message: input.message,
        relatedActivityId: input.relatedActivityId,
        actorId: input.actorId,
        read: false
    });

    return notification.save();
};

export const createManyNotifications = async (inputs: CreateNotificationInput[]) => {
    if (inputs.length === 0) return [];

    const docs = inputs.map((input) => ({
        recipientId: input.recipientId,
        type: input.type,
        title: input.title,
        message: input.message,
        relatedActivityId: input.relatedActivityId,
        actorId: input.actorId,
        read: false
    }));

    return Notification.insertMany(docs);
};

export const getUserNotifications = async (recipientId: string, limit = 50) => {
    const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 100);

    const [notifications, unreadCount] = await Promise.all([
        Notification.find({ recipientId })
            .sort({ createdAt: -1 })
            .limit(safeLimit)
            .populate('relatedActivityId', '_id title category subcategory status deleted')
            .populate('actorId', '_id name avatarUrl')
            .lean(),
        Notification.countDocuments({ recipientId, read: false })
    ]);

    return { notifications, unreadCount };
};

export const markAsRead = async (notificationId: string, recipientId: string) => {
    const notification = await Notification.findOneAndUpdate(
        { _id: notificationId, recipientId },
        { $set: { read: true } },
        { new: true }
    )
        .populate('relatedActivityId', '_id title category subcategory status deleted')
        .populate('actorId', '_id name avatarUrl')
        .lean();

    if (!notification) return null;

    const unreadCount = await Notification.countDocuments({ recipientId, read: false });
    return { notification, unreadCount };
};

export const markAllAsRead = async (recipientId: string) => {
    const result = await Notification.updateMany({ recipientId, read: false }, { $set: { read: true } });
    return {
        updatedCount: result.modifiedCount ?? 0,
        unreadCount: 0
    };
};

// Notifica a usuarios activos (distintos del creador) cuya categoría favorita coincida
// y cuya ubicación habitual esté dentro de su radio configurado respecto a la actividad.
export const notifyRecommendedUsersForActivity = async (activity: Pick<IActivityModel, '_id' | 'creatorId' | 'title' | 'category' | 'location'>) => {
    const activityCoords = activity.location?.coordinates;
    if (!Array.isArray(activityCoords) || activityCoords.length !== 2) {
        return [];
    }

    const normalizedCategory = String(activity.category ?? '').trim().toUpperCase();
    if (!normalizedCategory) return [];

    const candidateUsers = await User.find({
        _id: { $ne: activity.creatorId },
        deleted: false,
        isBanned: false,
        'preferences.favoriteCategories': normalizedCategory,
        'preferences.location.coordinates.0': { $exists: true },
        'preferences.location.coordinates.1': { $exists: true }
    })
        .select('_id preferences')
        .lean();

    const notificationsToCreate: CreateNotificationInput[] = [];

    for (const candidate of candidateUsers) {
        const userCoords = candidate.preferences?.location?.coordinates;
        if (!Array.isArray(userCoords) || userCoords.length !== 2) continue;

        const radiusKm =
            typeof candidate.preferences?.radiusKm === 'number' && candidate.preferences.radiusKm >= 1
                ? candidate.preferences.radiusKm
                : DEFAULT_USER_RADIUS_KM;

        const distance = haversineDistanceKm(userCoords as [number, number], activityCoords as [number, number]);
        if (distance <= radiusKm) {
            notificationsToCreate.push({
                recipientId: String(candidate._id),
                type: 'ACTIVITY_RECOMMENDED',
                title: 'Nueva actividad recomendada',
                message: `Se ha publicado "${activity.title}" (${normalizedCategory}) a ${distance.toFixed(1)} km de tu zona habitual.`,
                relatedActivityId: String(activity._id),
                actorId: String(activity.creatorId)
            });
        }
    }

    return createManyNotifications(notificationsToCreate);
};

export type NotificationRecord = INotification;

export default {
    haversineDistanceKm,
    createNotification,
    createManyNotifications,
    getUserNotifications,
    markAsRead,
    markAllAsRead,
    notifyRecommendedUsersForActivity
};

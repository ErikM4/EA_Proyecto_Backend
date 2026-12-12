import mongoose, { Document, Schema } from 'mongoose';

export const NOTIFICATION_TYPES = [
    'ACTIVITY_REPORTED',
    'ACTIVITY_AUTO_HIDDEN',
    'ACTIVITY_INVITE',
    'FRIEND_JOINED_ACTIVITY',
    'ACTIVITY_RECOMMENDED',
    'FRIEND_REQUEST',
    'ACTIVITY_NEW_PARTICIPANT',
    'STORE_HOST_REQUEST',
    'STORE_HOST_APPROVED',
    'STORE_HOST_REJECTED'
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface INotification {
    recipientId: mongoose.Types.ObjectId | string;
    type: NotificationType;
    title: string;
    message: string;
    relatedActivityId?: mongoose.Types.ObjectId | string;
    actorId?: mongoose.Types.ObjectId | string;
    read: boolean;
    createdAt?: Date;
    updatedAt?: Date;
}

export interface INotificationModel extends INotification, Document {}

const NotificationSchema: Schema = new Schema(
    {
        recipientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        type: { type: String, enum: NOTIFICATION_TYPES, required: true },
        title: { type: String, required: true, trim: true },
        message: { type: String, required: true, trim: true },
        relatedActivityId: { type: Schema.Types.ObjectId, ref: 'Activity', required: false },
        actorId: { type: Schema.Types.ObjectId, ref: 'User', required: false },
        read: { type: Boolean, default: false }
    },
    {
        timestamps: true,
        versionKey: false
    }
);

NotificationSchema.index({ recipientId: 1, createdAt: -1 });
NotificationSchema.index({ recipientId: 1, read: 1 });

export default mongoose.model<INotificationModel>('Notification', NotificationSchema);

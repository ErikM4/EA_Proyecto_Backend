import express from 'express';
import controller from '../controllers/Notification';
import { ValidateId } from '../middleware/Joi';
import { VerifyToken } from '../middleware/VerifyToken';

const router = express.Router();

/**
 * @openapi
 * components:
 *   schemas:
 *     Notification:
 *       type: object
 *       properties:
 *         _id:
 *           type: string
 *           readOnly: true
 *         recipientId:
 *           type: string
 *         type:
 *           type: string
 *           enum: [ACTIVITY_REPORTED, ACTIVITY_AUTO_HIDDEN, ACTIVITY_INVITE, FRIEND_JOINED_ACTIVITY, ACTIVITY_RECOMMENDED, FRIEND_REQUEST, ACTIVITY_NEW_PARTICIPANT, STORE_HOST_REQUEST, STORE_HOST_APPROVED, STORE_HOST_REJECTED]
 *         title:
 *           type: string
 *         message:
 *           type: string
 *         relatedActivityId:
 *           type: string
 *           nullable: true
 *         actorId:
 *           type: string
 *           nullable: true
 *         read:
 *           type: boolean
 *           default: false
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 */

/**
 * @openapi
 * /notifications:
 *   get:
 *     tags: [Notifications]
 *     summary: Lista las notificaciones del usuario autenticado y el total de no leídas
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 50 }
 *     responses:
 *       200:
 *         description: Listado de notificaciones y contador de no leídas
 *       401:
 *         description: No autorizado
 */
router.get('/', VerifyToken, controller.readMyNotifications);

/**
 * @openapi
 * /notifications/read-all:
 *   patch:
 *     tags: [Notifications]
 *     summary: Marca todas las notificaciones del usuario autenticado como leídas
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Todas las notificaciones marcadas como leídas
 *       401:
 *         description: No autorizado
 */
router.patch('/read-all', VerifyToken, controller.markAllNotificationsAsRead);

/**
 * @openapi
 * /notifications/{notificationId}/read:
 *   patch:
 *     tags: [Notifications]
 *     summary: Marca una notificación individual como leída
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: notificationId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Notificación marcada como leída
 *       400:
 *         description: Formato de ID inválido
 *       401:
 *         description: No autorizado
 *       404:
 *         description: Notificación no encontrada
 */
router.patch('/:notificationId/read', VerifyToken, ValidateId('notificationId'), controller.markNotificationAsRead);

export default router;

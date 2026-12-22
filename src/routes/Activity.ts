import express from 'express';
import controller from '../controllers/Activity';
import { ValidateId, ValidateJoi, Schemas } from '../middleware/Joi';
import VerifyToken, { RequireAdmin } from '../middleware/VerifyToken';
import { RequireAnyRole, RequireRole } from '../middleware/RequireRole';

const router = express.Router();

/**
 * @openapi
 * components:
 *   schemas:
 *     Activity:
 *       type: object
 *       required: [title, description, category, subcategory, location, schedule, capacity]
 *       properties:
 *         _id:
 *           type: string
 *           readOnly: true
 *           example: "654321098765432109876599"
 *         creatorId:
 *           type: string
 *           example: "654321098765432109876543"
 *         title:
 *           type: string
 *           example: "Pachanga 3v3 Baloncesto"
 *         description:
 *           type: string
 *           example: "Partidos casuales de baloncesto por la tarde"
 *         category:
 *           type: string
 *           enum: [SPORT, LEISURE]
 *           example: "SPORT"
 *         subcategory:
 *           type: string
 *           enum: [BASKETBALL, RUNNING, ARCADE, TCG_BOARDGAMES]
 *           example: "BASKETBALL"
 *         modality:
 *           type: string
 *           enum: [CASUAL, ORGANIZED]
 *           default: CASUAL
 *         status:
 *           type: string
 *           enum: [OPEN, FULL, COMPLETED, CANCELLED]
 *           default: OPEN
 *         location:
 *           type: object
 *           required: [addressName]
 *           properties:
 *             type:
 *               type: string
 *               default: "Point"
 *             coordinates:
 *               type: array
 *               items: { type: number }
 *               example: [2.0003, 41.2755]
 *             addressName:
 *               type: string
 *               example: "Pistas Campus PMT UPC, Castelldefels"
 *             isStoreLocation:
 *               type: boolean
 *               default: false
 *         route:
 *           type: object
 *           properties:
 *             distanceKm:
 *               type: number
 *               example: 5.2
 *             paceTarget:
 *               type: string
 *               example: "5:30 min/km"
 *             path:
 *               type: object
 *               properties:
 *                 type: { type: string, default: "LineString" }
 *                 coordinates:
 *                   type: array
 *                   items:
 *                     type: array
 *                     items: { type: number }
 *                   example: [[2.0003, 41.2755], [2.0050, 41.2800]]
 *         schedule:
 *           type: object
 *           required: [startTime, endTime]
 *           properties:
 *             startTime:
 *               type: string
 *               format: date-time
 *               example: "2026-11-10T17:00:00.000Z"
 *             endTime:
 *               type: string
 *               format: date-time
 *               example: "2026-11-10T19:00:00.000Z"
 *         capacity:
 *           type: object
 *           required: [maxParticipants]
 *           properties:
 *             minParticipants:
 *               type: integer
 *               default: 2
 *             maxParticipants:
 *               type: integer
 *               example: 6
 *         pricing:
 *           type: object
 *           properties:
 *             price:
 *               type: number
 *               default: 0
 *             prizeInfo:
 *               type: string
 *         deleted:
 *           type: boolean
 *           readOnly: true
 *           default: false
 *         deletedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *           readOnly: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *           readOnly: true
 *         updatedAt:
 *           type: string
 *           format: date-time
 *           readOnly: true
 *     ActivityUpdateInput:
 *       type: object
 *       properties:
 *         title:
 *           type: string
 *           example: "Pachanga 3v3 Baloncesto (Horario Modificado)"
 *         description:
 *           type: string
 *           example: "Se ajusta la hora de inicio por disponibilidad de pista"
 *         category:
 *           type: string
 *           enum: [SPORT, LEISURE]
 *         subcategory:
 *           type: string
 *           enum: [BASKETBALL, RUNNING, ARCADE, TCG_BOARDGAMES]
 *         modality:
 *           type: string
 *           enum: [CASUAL, ORGANIZED]
 *         status:
 *           type: string
 *           enum: [OPEN, FULL, COMPLETED, CANCELLED]
 *         location:
 *           type: object
 *           properties:
 *             type:
 *               type: string
 *               default: "Point"
 *             coordinates:
 *               type: array
 *               items: { type: number }
 *               example: [2.0003, 41.2755]
 *             addressName:
 *               type: string
 *               example: "Pistas Campus PMT UPC, Castelldefels"
 *             isStoreLocation:
 *               type: boolean
 *         route:
 *           type: object
 *           properties:
 *             distanceKm:
 *               type: number
 *             paceTarget:
 *               type: string
 *             path:
 *               type: object
 *               properties:
 *                 type: { type: string, default: "LineString" }
 *                 coordinates:
 *                   type: array
 *                   items:
 *                     type: array
 *                     items: { type: number }
 *         schedule:
 *           type: object
 *           properties:
 *             startTime:
 *               type: string
 *               format: date-time
 *               example: "2026-11-10T17:30:00.000Z"
 *             endTime:
 *               type: string
 *               format: date-time
 *               example: "2026-11-10T19:30:00.000Z"
 *         capacity:
 *           type: object
 *           properties:
 *             minParticipants:
 *               type: integer
 *             maxParticipants:
 *               type: integer
 *         pricing:
 *           type: object
 *           properties:
 *             price:
 *               type: number
 *             prizeInfo:
 *               type: string
 */

/**
 * @openapi
 * /activities:
 *   post:
 *     tags: [Activities]
 *     summary: Crea una nueva actividad (ADMIN o STORE_HOST)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/Activity'
 *           examples:
 *             soloDireccion:
 *               summary: Solo dirección (geocodificación automática)
 *               value:
 *                 title: "Pachanga 3v3 Baloncesto"
 *                 description: "Partidos casuales de baloncesto por la tarde"
 *                 category: "SPORT"
 *                 subcategory: "BASKETBALL"
 *                 modality: "CASUAL"
 *                 location:
 *                   addressName: "Vilanova i la Geltrú, Barcelona"
 *                   isStoreLocation: false
 *                 schedule:
 *                   startTime: "2026-12-10T17:00:00.000Z"
 *                   endTime: "2026-12-10T19:00:00.000Z"
 *                 capacity:
 *                   minParticipants: 2
 *                   maxParticipants: 6
 *                 pricing:
 *                   price: 0
 *             conCoordenadas:
 *               summary: Con coordenadas exactas (GeoJSON Point)
 *               value:
 *                 title: "Pachanga 3v3 Baloncesto"
 *                 description: "Partidos casuales de baloncesto por la tarde"
 *                 category: "SPORT"
 *                 subcategory: "BASKETBALL"
 *                 modality: "ORGANIZED"
 *                 location:
 *                   type: "Point"
 *                   coordinates: [1.7254, 41.2241]
 *                   addressName: "Parc de Baix-a-Mar, Vilanova i la Geltrú"
 *                   isStoreLocation: false
 *                 schedule:
 *                   startTime: "2026-12-10T17:00:00.000Z"
 *                   endTime: "2026-12-10T19:00:00.000Z"
 *                 capacity:
 *                   minParticipants: 2
 *                   maxParticipants: 6
 *                 pricing:
 *                   price: 0
 *                   prizeInfo: "Camiseta del torneo"
 *     responses:
 *       201:
 *         description: Actividad creada exitosamente
 *       400:
 *         description: Parámetros inválidos
 *       401:
 *         description: No autorizado
 *       422:
 *         description: Error de validación de Joi o geocodificación
 */
router.post('/', VerifyToken, RequireAnyRole('ADMIN', 'STORE_HOST', 'USER'), ValidateJoi(Schemas.activity.create), controller.createActivity);

/**
 * @openapi
 * /activities:
 *   get:
 *     tags: [Activities]
 *     summary: Lista actividades paginadas con filtros
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *       - in: query
 *         name: sortBy
 *         schema:
 *           type: string
 *           default: createdAt
 *       - in: query
 *         name: sortOrder
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *           default: desc
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *       - in: query
 *         name: subcategory
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [OPEN, FULL, COMPLETED, CANCELLED]
 *       - in: query
 *         name: showDeleted
 *         schema:
 *           type: boolean
 *           default: false
 *       - in: query
 *         name: lat
 *         schema:
 *           type: number
 *       - in: query
 *         name: lng
 *         schema:
 *           type: number
 *       - in: query
 *         name: radiusKm
 *         schema:
 *           type: number
 *           default: 10
 *     responses:
 *       200:
 *         description: Listado devuelto con éxito
 *       401:
 *         description: No autorizado
 */
router.get('/', VerifyToken, controller.readAllPaginated);

/**
 * @openapi
 * /activities/joined:
 *   get:
 *     tags: [Activities]
 *     summary: Lista las actividades a las que está inscrito el usuario
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Actividades activas del usuario autenticado
 *       401:
 *         description: No autorizado
 */
router.get('/joined', VerifyToken, RequireRole('USER'), controller.readJoinedActivities);

/**
 * @openapi
 * /activities/{activityId}/participants:
 *   post:
 *     tags: [Activities]
 *     summary: Inscribe al usuario autenticado en una actividad disponible
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Inscripción realizada
 *       403:
 *         description: Se requiere un usuario activo con rol USER o ADMIN
 *       404:
 *         description: Actividad no encontrada o archivada
 *       409:
 *         description: Ya está inscrito o la actividad no está disponible
 */
router.post('/:activityId/participants', VerifyToken, RequireAnyRole('USER', 'ADMIN'), ValidateId('activityId'), controller.joinActivity);

/**
 * @openapi
 * /activities/{activityId}/participants:
 *   delete:
 *     tags: [Activities]
 *     summary: Cancela la inscripción del usuario autenticado en una actividad
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Inscripción cancelada
 *       403:
 *         description: Se requiere un usuario activo con rol USER o ADMIN
 *       404:
 *         description: Actividad no encontrada o archivada
 *       409:
 *         description: El usuario no estaba inscrito o la actividad ya finalizó/se canceló
 */
router.delete('/:activityId/participants', VerifyToken, RequireAnyRole('USER', 'ADMIN'), ValidateId('activityId'), controller.leaveActivity);

/**
 * @openapi
 * /activities/{activityId}/invite:
 *   post:
 *     tags: [Activities]
 *     summary: Invita a un amigo a inscribirse en una actividad con plazas disponibles
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Invitación enviada
 */
router.post('/:activityId/invite', VerifyToken, ValidateId('activityId'), controller.inviteFriend);

/**
 * @openapi
 * /activities/{activityId}:
 *   get:
 *     tags: [Activities]
 *     summary: Obtiene el detalle de una actividad por ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Detalle de la actividad
 *       400:
 *         description: Formato de ID inválido
 *       401:
 *         description: No autorizado
 *       404:
 *         description: Actividad no encontrada
 */
router.get('/:activityId', VerifyToken, ValidateId('activityId'), controller.readActivity);

/**
 * @openapi
 * /activities/{activityId}:
 *   put:
 *     tags: [Activities]
 *     summary: Actualiza los campos de una actividad
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ActivityUpdateInput'
 *     responses:
 *       200:
 *         description: Actividad actualizada correctamente
 *       400:
 *         description: Formato de ID inválido
 *       401:
 *         description: No autorizado
 *       404:
 *         description: Actividad no encontrada
 *       422:
 *         description: Parámetros del body no permitidos o inválidos
 */
router.put('/:activityId', VerifyToken, RequireAnyRole('ADMIN', 'STORE_HOST', 'USER'), ValidateId('activityId'), ValidateJoi(Schemas.activity.update), controller.updateActivity);

/**
 * @openapi
 * /activities/{activityId}/route:
 *   patch:
 *     tags: [Activities]
 *     summary: Guarda o actualiza el recorrido GPS (GeoJSON LineString) de una actividad
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Recorrido guardado correctamente
 *       403:
 *         description: Solo creador, participante inscrito o ADMIN
 *       404:
 *         description: Actividad no encontrada
 */
router.patch('/:activityId/route', VerifyToken, RequireAnyRole('ADMIN', 'STORE_HOST', 'USER'), ValidateId('activityId'), ValidateJoi(Schemas.activity.saveRoute), controller.saveActivityRoute);

/**
 * @openapi
 * /activities/bulk-soft-delete:
 *   patch:
 *     tags: [Activities]
 *     summary: Borrado lógico masivo de actividades
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [ids]
 *             properties:
 *               ids:
 *                 type: array
 *                 items: { type: string }
 *     responses:
 *       204:
 *         description: Actividades archivadas lógicamente
 *       400:
 *         description: Lista de IDs requerida
 */
router.patch('/bulk-soft-delete', VerifyToken, RequireAdmin, controller.bulkSoftDelete);

/**
 * @openapi
 * /activities/bulk:
 *   delete:
 *     tags: [Activities]
 *     summary: Borrado físico masivo de actividades
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [ids]
 *             properties:
 *               ids:
 *                 type: array
 *                 items: { type: string }
 *     responses:
 *       204:
 *         description: Actividades eliminadas de la BD
 */
router.delete('/bulk', VerifyToken, RequireAdmin, controller.bulkHardDelete);

/**
 * @openapi
 * /activities/{activityId}/soft-delete:
 *   patch:
 *     tags: [Activities]
 *     summary: Borrado lógico de una actividad
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       204:
 *         description: Actividad marcada como eliminada
 *       404:
 *         description: Actividad no encontrada
 */
router.patch('/:activityId/soft-delete', VerifyToken, RequireAdmin, ValidateId('activityId'), controller.softDeleteActivity);

/**
 * @openapi
 * /activities/{activityId}/restore:
 *   patch:
 *     tags: [Activities]
 *     summary: Restaura una actividad archivada
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Actividad restaurada con éxito
 *       404:
 *         description: Actividad no encontrada
 */
router.patch('/:activityId/restore', VerifyToken, RequireAdmin, ValidateId('activityId'), controller.restoreActivity);

/**
 * @openapi
 * /activities/{activityId}:
 *   delete:
 *     tags: [Activities]
 *     summary: Borrado físico de una actividad
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: activityId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       204:
 *         description: Actividad eliminada físicamente
 *       404:
 *         description: Actividad no encontrada
 */
router.delete('/:activityId', VerifyToken, RequireAdmin, ValidateId('activityId'), controller.hardDeleteActivity);

export default router;

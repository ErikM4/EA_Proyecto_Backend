import Activity, { IActivity, IActivityLocation } from '../models/Activity';
import User from '../models/User';
import Logging from '../library/Logging';
import CategoryService from './CategoryService';
import { sendDirectActivityMessage } from './ChatService';
import GeocodingService from './GeocodingService';
import NotificationService from './NotificationService';

export interface ActivityQueryParams {
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    search?: string;
    category?: string;
    subcategory?: string;
    status?: string;
    showDeleted?: boolean;
    userRole?: string;
    lat?: number;
    lng?: number;
    radiusKm?: number;
}

const MAX_OPEN_ACTIVITIES_PER_USER = 2;
const MIN_ADVANCE_MINUTES = 60;

const BLOCKED_TERMS = ['apuesta', 'apuestas', 'casino', 'sexo', 'porn', 'onlyfans', 'cripto', 'forex', 'whatsapp.com', 't.me/', 'http://', 'https://'];

function createHttpError(message: string, status: number) {
    const error = new Error(message) as Error & { status?: number };
    error.status = status;
    return error;
}

const resolveLocationCoordinates = async (location: IActivityLocation): Promise<IActivityLocation> => {
    const hasCoordinates = Array.isArray(location.coordinates) && location.coordinates.length === 2;

    if (hasCoordinates) {
        return {
            ...location,
            type: 'Point'
        };
    }

    const resolved = await GeocodingService.geocodeAddress(location.addressName);
    if (!resolved) {
        throw createHttpError(`No se pudieron resolver las coordenadas para la dirección "${location.addressName}". Indica una dirección más precisa o envía coordinates [longitud, latitud].`, 422);
    }

    return {
        ...location,
        type: 'Point',
        coordinates: resolved
    };
};

export type JoinActivityResult = { status: 'joined'; activity: IActivity } | { status: 'not_found' | 'already_joined' | 'unavailable' | 'user_not_allowed' };

const assertValidCategory = async (category: string, subcategory: string) => {
    const isValid = await CategoryService.isValidCategoryPair(category, subcategory);
    if (!isValid) {
        throw createHttpError('La categoría o subcategoría seleccionada no existe o está archivada', 422);
    }
};

const assertCleanContent = (title?: string, description?: string) => {
    const combined = `${title ?? ''} ${description ?? ''}`.toLowerCase();
    const matched = BLOCKED_TERMS.find((term) => combined.includes(term));
    if (matched) {
        throw createHttpError('El título o la descripción contienen enlaces o términos no permitidos en la plataforma. Usa solo texto descriptivo sobre la actividad.', 422);
    }
};

const assertValidSchedule = (startTime?: Date | string, endTime?: Date | string, isNew = true) => {
    if (!startTime) return;
    const start = new Date(startTime);
    if (Number.isNaN(start.getTime())) {
        throw createHttpError('La fecha de inicio no tiene un formato válido.', 422);
    }

    if (isNew) {
        const minAllowedStart = Date.now() + MIN_ADVANCE_MINUTES * 60 * 1000;
        if (start.getTime() < minAllowedStart) {
            throw createHttpError('La actividad debe programarse con al menos 1 hora de antelación respecto a la hora actual.', 422);
        }
    }

    if (endTime) {
        const end = new Date(endTime);
        if (end.getTime() <= start.getTime()) {
            throw createHttpError('La hora de finalización debe ser posterior a la hora de inicio.', 422);
        }
    }
};

const assertRolePermissions = async (data: Partial<IActivity>, actorRole?: string, actorId?: string, isNew = true) => {
    if (actorRole !== 'USER') return;

    if (data.modality && data.modality !== 'CASUAL') {
        throw createHttpError('Los usuarios estándar solo pueden crear actividades de modalidad CASUAL. Los eventos organizados son exclusivos de tiendas.', 403);
    }

    if (data.location?.isStoreLocation === true) {
        throw createHttpError('Solo las cuentas de tienda (STORE_HOST) pueden marcar una actividad como ubicación oficial de tienda.', 403);
    }

    if ((data.pricing?.price ?? 0) > 0 || Boolean(data.pricing?.prizeInfo?.trim())) {
        throw createHttpError('Las actividades creadas por usuarios deben ser gratuitas (0 €) y sin premios asociados.', 403);
    }

    if (isNew && actorId) {
        const activeCount = await Activity.countDocuments({
            creatorId: actorId,
            deleted: false,
            deletedAt: null,
            status: 'OPEN'
        });

        if (activeCount >= MAX_OPEN_ACTIVITIES_PER_USER) {
            throw createHttpError(`Ya tienes ${MAX_OPEN_ACTIVITIES_PER_USER} actividades abiertas simultáneamente. Completa o cancela una antes de publicar otra.`, 429);
        }
    }
};

// Guardamos la actividad con el identificador de quien la ha publicado.
// Crear una actividad nueva
export const createActivity = async (data: IActivity, actorRole?: string) => {
    const creatorId = data.creatorId ? String(data.creatorId) : undefined;
    let effectiveRole = actorRole;

    if (!effectiveRole && creatorId) {
        const creator = await User.findById(creatorId).select('role');
        effectiveRole = creator?.role;
    }

    assertCleanContent(data.title, data.description);
    assertValidSchedule(data.schedule?.startTime, data.schedule?.endTime, true);
    await assertRolePermissions(data, effectiveRole, creatorId, true);
    await assertValidCategory(data.category, data.subcategory);

    const resolvedLocation = await resolveLocationCoordinates(data.location);
    const activity = new Activity({
        ...data,
        modality: effectiveRole === 'USER' ? 'CASUAL' : data.modality,
        pricing: effectiveRole === 'USER' ? { price: 0 } : data.pricing,
        location: {
            ...resolvedLocation,
            isStoreLocation: effectiveRole === 'USER' ? false : Boolean(resolvedLocation.isStoreLocation)
        }
    });
    const savedActivity = await activity.save();

    try {
        await NotificationService.notifyRecommendedUsersForActivity(savedActivity);
    } catch (notifyError) {
        Logging.error(notifyError);
    }

    return savedActivity;
};

// Obtener actividad por ID (Comprueba borrado según rol)
export const getActivityById = (activityId: string, userRole?: string) => {
    const filter: Record<string, unknown> = { _id: activityId };

    // Los usuarios no administradores solo pueden consultar actividades activas.
    if (userRole !== 'ADMIN') {
        filter.deleted = false;
        filter.deletedAt = null;
    }

    return Activity.findOne(filter).populate('creatorId', 'name email avatarUrl');
};

// Listado paginado con filtros, ordenación y control de Soft Delete por Rol
export const getAllActivitiesPaginated = async (params: ActivityQueryParams) => {
    // Calculamos el tramo que MongoDB debe devolver para la página elegida.
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.max(1, Number(params.limit) || 10);
    const skip = (page - 1) * limit;

    const sortBy = params.sortBy || 'createdAt';
    const sortOrder = params.sortOrder === 'asc' ? 1 : -1;

    // Este filtro reúne la búsqueda, el estado y la regla de elementos archivados.
    const filter: Record<string, unknown> = {};

    // Control de Soft Delete según el rol JWT
    if (params.userRole !== 'ADMIN' || params.showDeleted !== true) {
        // El filtro deletedAt:null excluye siempre las archivadas para USER y por defecto para ADMIN.
        // Comprobamos deleted también para mantener consistencia con documentos antiguos.
        filter.deleted = false;
        filter.deletedAt = null;
    }

    // Filtros de búsqueda
    if (params.search) {
        filter.$or = [
            { title: { $regex: params.search, $options: 'i' } },
            { description: { $regex: params.search, $options: 'i' } },
            { 'location.addressName': { $regex: params.search, $options: 'i' } }
        ];
    }

    if (params.category) filter.category = params.category;
    if (params.subcategory) filter.subcategory = params.subcategory;
    if (params.status) filter.status = params.status;
    if (params.lat !== undefined && params.lng !== undefined && !Number.isNaN(params.lat) && !Number.isNaN(params.lng)) {
        const radiusKm = params.radiusKm && params.radiusKm > 0 ? params.radiusKm : 10;
        const earthRadiusKm = 6378.1;

        filter.location = {
            $geoWithin: {
                $centerSphere: [[params.lng, params.lat], radiusKm / earthRadiusKm]
            }
        };
    }

    // Pedimos los resultados y el total a la vez para reducir el tiempo de respuesta.
    const [activities, totalCount] = await Promise.all([
        Activity.find(filter)
            .sort({ [sortBy]: sortOrder })
            .skip(skip)
            .limit(limit)
            .populate('creatorId', 'name email avatarUrl'),
        Activity.countDocuments(filter)
    ]);

    return {
        data: activities,
        totalDocs: totalCount,
        totalPages: Math.ceil(totalCount / limit),
        currentPage: page
    };
};

export const getJoinedActivities = (userId: string) => {
    // Solo devolvemos actividades activas donde la persona ya está inscrita.
    return Activity.find({
        deleted: false,
        deletedAt: null,
        'participants.userId': userId
    }).sort({ 'schedule.startTime': 1 });
};

export const joinActivity = async (activityId: string, userId: string): Promise<JoinActivityResult> => {
    // Solo una cuenta USER o ADMIN activa y sin bloqueo puede apuntarse.
    const user = await User.findOne({
        _id: userId,
        role: { $in: ['USER', 'ADMIN'] },
        deleted: false,
        isBanned: false
    }).select('name avatarUrl');

    if (!user) {
        return { status: 'user_not_allowed' };
    }

    // La inscripción se hace en una sola operación para evitar superar el aforo.
    const activity = await Activity.findOneAndUpdate(
        {
            _id: activityId,
            deleted: false,
            deletedAt: null,
            status: 'OPEN',
            'participants.userId': { $ne: user._id },
            $expr: {
                $lt: [{ $size: { $ifNull: ['$participants', []] } }, '$capacity.maxParticipants']
            }
        },
        {
            $push: {
                participants: {
                    userId: user._id,
                    name: user.name,
                    avatarUrl: user.avatarUrl
                }
            }
        },
        { new: true }
    );

    if (!activity) {
        // Consultamos el motivo del rechazo para devolver un mensaje claro.
        const currentActivity = await Activity.findOne({
            _id: activityId,
            deleted: false,
            deletedAt: null
        });

        if (!currentActivity) return { status: 'not_found' };
        if (currentActivity.participants?.some((participant) => String(participant.userId) === userId)) {
            return { status: 'already_joined' };
        }
        return { status: 'unavailable' };
    }

    if (activity.participants.length >= activity.capacity.maxParticipants) {
        // Cambiamos el estado cuando ya se ha alcanzado el aforo máximo.
        await Activity.updateOne({ _id: activity._id, status: 'OPEN' }, { status: 'FULL' });
        activity.status = 'FULL';
    } else {
        // Si aún quedan plazas libres, avisamos a los usuarios que tengan a esta persona como amiga.
        try {
            const participantIds = new Set(activity.participants.map((p) => String(p.userId)));
            const followers = await User.find({
                friends: user._id,
                deleted: false,
                isBanned: false
            })
                .select('_id')
                .lean();

            const eligibleFollowers = followers.filter((f) => !participantIds.has(String(f._id)));

            await Promise.all([
                ...eligibleFollowers.map((f) =>
                    sendDirectActivityMessage({
                        senderId: String(user._id),
                        senderName: user.name,
                        recipientId: String(f._id),
                        type: 'friend_joined_activity',
                        text: `${user.name} se ha unido a ${activity.title}, ¿te apuntas?`,
                        activity: {
                            _id: activity._id,
                            title: activity.title,
                            category: activity.category,
                            startTime: activity.schedule?.startTime,
                            addressName: activity.location?.addressName
                        }
                    })
                ),
                NotificationService.createManyNotifications(
                    eligibleFollowers
                        .filter((f) => String(f._id) !== String(activity.creatorId))
                        .map((f) => ({
                            recipientId: String(f._id),
                            type: 'FRIEND_JOINED_ACTIVITY',
                            title: 'Un amigo se unió a una actividad',
                            message: `${user.name} se ha unido a "${activity.title}" y aún quedan plazas libres.`,
                            relatedActivityId: String(activity._id),
                            actorId: String(user._id)
                        }))
                )
            ]);
        } catch (notifyError) {
            Logging.error(notifyError);
        }
    }

    if (activity.creatorId && String(activity.creatorId) !== String(user._id)) {
        try {
            await NotificationService.createNotification({
                recipientId: String(activity.creatorId),
                type: 'ACTIVITY_NEW_PARTICIPANT',
                title: 'Nuevo participante en tu actividad',
                message: `${user.name} se ha unido a tu actividad "${activity.title}" (${activity.participants.length}/${activity.capacity.maxParticipants} plazas).`,
                relatedActivityId: String(activity._id),
                actorId: String(user._id)
            });
        } catch (notifyError) {
            Logging.error(notifyError);
        }
    }

    return { status: 'joined', activity };
};

type LeaveActivityResult = { status: 'left'; activity: IActivity } | { status: 'not_found' } | { status: 'not_joined' } | { status: 'not_allowed_status' };

const leaveActivity = async (activityId: string, userId: string): Promise<LeaveActivityResult> => {
    const activity = await Activity.findOne({ _id: activityId, deleted: { $ne: true } });
    if (!activity) {
        return { status: 'not_found' };
    }

    if (activity.status === 'COMPLETED' || activity.status === 'CANCELLED') {
        return { status: 'not_allowed_status' };
    }

    const initialCount = activity.participants.length;
    activity.participants = activity.participants.filter((p) => p.userId.toString() !== userId);

    if (activity.participants.length === initialCount) {
        return { status: 'not_joined' };
    }

    if (activity.status === 'FULL' && activity.participants.length < activity.capacity.maxParticipants) {
        activity.status = 'OPEN';
    }

    await activity.save();
    return { status: 'left', activity };
};

// Actualiza los campos de una actividad que sigue activa.
export const updateActivity = async (activityId: string, data: Partial<IActivity>, actor?: { id: string; role: string }) => {
    const activity = await Activity.findOne({ _id: activityId, deleted: false });
    if (!activity) return null;

    if (actor && actor.role !== 'ADMIN' && String(activity.creatorId) !== actor.id) {
        throw createHttpError('Solo el creador de la actividad o un administrador puede modificarla.', 403);
    }

    assertCleanContent(data.title, data.description);
    if (data.schedule) {
        assertValidSchedule(data.schedule.startTime ?? activity.schedule.startTime, data.schedule.endTime ?? activity.schedule.endTime, false);
    }
    await assertRolePermissions(data, actor?.role, actor?.id, false);

    // Validamos la categoría y subcategoría si se han modificado.
    if (data.category || data.subcategory) {
        const categoryToCheck = data.category || activity.category;
        const subcategoryToCheck = data.subcategory || activity.subcategory;
        await assertValidCategory(categoryToCheck, subcategoryToCheck);
    }

    if (data.location) {
        const addressChanged = Boolean(data.location.addressName && data.location.addressName !== activity.location.addressName);
        const mergedLocation: IActivityLocation = {
            type: 'Point',
            addressName: data.location.addressName ?? activity.location.addressName,
            isStoreLocation: actor?.role === 'USER' ? false : (data.location.isStoreLocation ?? activity.location.isStoreLocation),
            coordinates: data.location.coordinates ?? (addressChanged ? undefined : activity.location.coordinates)
        };

        data.location = await resolveLocationCoordinates(mergedLocation);
    }

    Object.assign(activity, data);
    const savedActivity = await activity.save();

    try {
        await NotificationService.notifyRecommendedUsersForActivity(savedActivity);
    } catch (notifyError) {
        Logging.error(notifyError);
    }

    return savedActivity;
};

// Archiva una actividad sin quitarla de la base de datos.
export const softDeleteActivity = (activityId: string) => {
    return Activity.findByIdAndUpdate(activityId, { deleted: true, deletedAt: new Date() }, { new: true });
};

// Recupera una actividad archivada usando su identificador.
export const restoreActivity = (activityId: string) => {
    return Activity.findByIdAndUpdate(activityId, { deleted: false, deletedAt: null }, { new: true });
};

// Archiva varias actividades en una sola operación.
export const bulkSoftDeleteActivities = (ids: string[]) => {
    return Activity.updateMany({ _id: { $in: ids } }, { $set: { deleted: true, deletedAt: new Date() } });
};

// Elimina una actividad de forma definitiva.
export const hardDeleteActivity = (activityId: string) => {
    return Activity.findByIdAndDelete(activityId);
};

// Elimina varias actividades de forma definitiva.
export const bulkHardDeleteActivities = (ids: string[]) => {
    return Activity.deleteMany({ _id: { $in: ids } });
};

export type InviteFriendResult =
    | { status: 'invited'; message: Awaited<ReturnType<typeof sendDirectActivityMessage>> }
    | { status: 'not_found' }
    | { status: 'friend_not_found' }
    | { status: 'unavailable' };

export const inviteFriendToActivity = async (activityId: string, senderId: string, friendId: string): Promise<InviteFriendResult> => {
    const [sender, friend, activity] = await Promise.all([
        User.findOne({ _id: senderId, deleted: false, isBanned: false }).select('_id name').lean(),
        User.findOne({ _id: friendId, deleted: false, isBanned: false }).select('_id name').lean(),
        Activity.findOne({ _id: activityId, deleted: false, deletedAt: null }).lean()
    ]);

    if (!activity) return { status: 'not_found' };
    if (!sender || !friend || senderId === friendId) return { status: 'friend_not_found' };
    if (activity.status !== 'OPEN' || (activity.participants?.length ?? 0) >= activity.capacity.maxParticipants) {
        return { status: 'unavailable' };
    }

    const message = await sendDirectActivityMessage({
        senderId: String(sender._id),
        senderName: sender.name,
        recipientId: String(friend._id),
        type: 'activity_invite',
        text: `${sender.name} te ha invitado a ${activity.title}`,
        activity: {
            _id: activity._id,
            title: activity.title,
            category: activity.category,
            startTime: activity.schedule?.startTime,
            addressName: activity.location?.addressName
        }
    });

    try {
        await NotificationService.createNotification({
            recipientId: String(friend._id),
            type: 'ACTIVITY_INVITE',
            title: 'Invitación a una actividad',
            message: `${sender.name} te ha invitado a "${activity.title}".`,
            relatedActivityId: String(activity._id),
            actorId: String(sender._id)
        });
    } catch (notifyError) {
        Logging.error(notifyError);
    }

    return { status: 'invited', message };
};

export interface SaveActivityRouteInput {
    coordinates: [number, number][];
    distanceKm?: number;
    paceTarget?: string;
    durationSeconds?: number;
    startedAt?: Date | string;
    finishedAt?: Date | string;
}

const toRadians = (deg: number) => (deg * Math.PI) / 180;

const computeLineStringDistanceKm = (coordinates: [number, number][]): number => {
    let totalKm = 0;
    for (let i = 1; i < coordinates.length; i++) {
        const [lng1, lat1] = coordinates[i - 1];
        const [lng2, lat2] = coordinates[i];
        const earthRadiusKm = 6371;
        const dLat = toRadians(lat2 - lat1);
        const dLng = toRadians(lng2 - lng1);
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        totalKm += earthRadiusKm * c;
    }
    return Number(totalKm.toFixed(3));
};

export const saveActivityRoute = async (activityId: string, routeInput: SaveActivityRouteInput, actor: { id: string; role: string }) => {
    const activity = await Activity.findOne({ _id: activityId, deleted: false, deletedAt: null });
    if (!activity) return null;

    if (activity.status === 'CANCELLED') {
        throw createHttpError('No se puede registrar un recorrido en una actividad cancelada.', 409);
    }

    const isCreator = String(activity.creatorId) === actor.id;
    const isParticipant = activity.participants.some((p) => String(p.userId) === actor.id);
    if (actor.role !== 'ADMIN' && !isCreator && !isParticipant) {
        throw createHttpError('Solo el creador o un participante inscrito puede registrar el recorrido de la actividad.', 403);
    }

    const distanceKm =
        typeof routeInput.distanceKm === 'number' && !Number.isNaN(routeInput.distanceKm) ? Number(routeInput.distanceKm.toFixed(3)) : computeLineStringDistanceKm(routeInput.coordinates);

    activity.route = {
        distanceKm,
        paceTarget: routeInput.paceTarget?.trim() || undefined,
        durationSeconds: routeInput.durationSeconds,
        startedAt: routeInput.startedAt ? new Date(routeInput.startedAt) : undefined,
        finishedAt: routeInput.finishedAt ? new Date(routeInput.finishedAt) : undefined,
        recordedBy: actor.id,
        path: {
            type: 'LineString',
            coordinates: routeInput.coordinates
        }
    };

    return activity.save();
};

export default {
    createActivity,
    getActivityById,
    getAllActivitiesPaginated,
    getJoinedActivities,
    joinActivity,
    leaveActivity,
    inviteFriendToActivity,
    updateActivity,
    saveActivityRoute,
    softDeleteActivity,
    restoreActivity,
    bulkSoftDeleteActivities,
    hardDeleteActivity,
    bulkHardDeleteActivities
};

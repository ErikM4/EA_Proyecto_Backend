import mongoose from 'mongoose';
import Report, { IReport, ReportReason, ReportStatus, ReportTargetType } from '../models/Report';
import Activity from '../models/Activity';
import Logging from '../library/Logging';
import NotificationService from './NotificationService';

const AUTO_HIDE_ACTIVITY_REPORT_THRESHOLD = 3;

export interface ReportQueryParams {
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    search?: string;
    status?: ReportStatus;
    reason?: ReportReason;
    targetType?: ReportTargetType;
    showDeleted?: boolean;
    userRole?: string;
}

const createHttpError = (status: number, message: string) => {
    const err = new Error(message) as Error & { status?: number };
    err.status = status;
    return err;
};

// El controlador asigna el autor antes de guardar el reporte.
// Crear un nuevo reporte (Enviado por un usuario)
export const createReport = async (data: IReport) => {
    // 1. Evitar múltiples reportes del mismo usuario sobre el mismo objetivo
    const existingReport = await Report.findOne({
        reporterId: data.reporterId,
        targetType: data.targetType,
        targetId: data.targetId,
        deleted: false
    });

    if (existingReport) {
        throw createHttpError(409, 'Ya has enviado una denuncia sobre este elemento.');
    }

    const report = new Report(data);
    const savedReport = await report.save();

    // 2. Auto-moderación preventiva: ocultar actividad si alcanza 3 denunciantes únicos
    if (savedReport.targetType === 'ACTIVITY' && mongoose.Types.ObjectId.isValid(String(savedReport.targetId))) {
        const [activity, distinctReporters] = await Promise.all([
            Activity.findById(savedReport.targetId).select('_id title creatorId autoHiddenByReports').lean(),
            Report.distinct('reporterId', {
                targetType: 'ACTIVITY',
                targetId: savedReport.targetId,
                deleted: false,
                status: { $ne: 'DISMISSED' }
            })
        ]);

        const reportCount = distinctReporters.length;
        const reachedAutoHideThreshold = reportCount >= AUTO_HIDE_ACTIVITY_REPORT_THRESHOLD;

        if (reachedAutoHideThreshold) {
            await Activity.findByIdAndUpdate(savedReport.targetId, {
                $set: {
                    deleted: true,
                    deletedAt: new Date(),
                    autoHiddenByReports: true
                }
            });
        }

        try {
            if (activity?.creatorId && String(activity.creatorId) !== String(savedReport.reporterId)) {
                const countLabel = reportCount === 1 ? '1 denuncia acumulada' : `${reportCount} denuncias acumuladas`;
                await NotificationService.createNotification({
                    recipientId: String(activity.creatorId),
                    type: 'ACTIVITY_REPORTED',
                    title: 'Actividad denunciada',
                    message: `Tu actividad "${activity.title}" ha recibido una denuncia (${countLabel}).`,
                    relatedActivityId: String(activity._id),
                    actorId: String(savedReport.reporterId)
                });

                if (reachedAutoHideThreshold && !activity.autoHiddenByReports) {
                    await NotificationService.createNotification({
                        recipientId: String(activity.creatorId),
                        type: 'ACTIVITY_AUTO_HIDDEN',
                        title: 'Actividad ocultada automáticamente',
                        message: `Tu actividad "${activity.title}" ha sido ocultada automáticamente por acumular ${reportCount} denuncias de usuarios.`,
                        relatedActivityId: String(activity._id),
                        actorId: String(savedReport.reporterId)
                    });
                }
            }
        } catch (notifyError) {
            Logging.error(notifyError);
        }
    }

    return savedReport;
};

// Busca un reporte y oculta los archivados a quien no sea administrador.
export const getReportById = async (reportId: string, userRole?: string) => {
    const filter: Record<string, unknown> = { _id: reportId };

    if (userRole !== 'ADMIN') {
        filter.deleted = false;
    }

    const report = await Report.findOne(filter).populate('reporterId', 'name email avatarUrl');
    if (!report) return null;

    const targetModel = report.targetType === 'ACTIVITY' ? 'Activity' : 'User';
    return report.populate({ path: 'targetId', model: targetModel });
};

// Devuelve reportes por páginas y aplica los filtros de la tabla.
export const getAllReportsPaginated = async (params: ReportQueryParams) => {
    // Calculamos el tramo que corresponde a la página solicitada.
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.max(1, Number(params.limit) || 10);
    const skip = (page - 1) * limit;

    const sortBy = params.sortBy || 'createdAt';
    const sortOrder = params.sortOrder === 'asc' ? 1 : -1;

    const filter: Record<string, unknown> = {};

    // Los reportes archivados solo aparecen cuando un administrador los solicita.
    if (params.userRole !== 'ADMIN') {
        filter.deleted = false;
    } else if (params.showDeleted !== true) {
        filter.deleted = false;
    }

    if (params.search) {
        filter.$or = [{ description: { $regex: params.search, $options: 'i' } }, { adminNotes: { $regex: params.search, $options: 'i' } }];
    }

    if (params.status) filter.status = params.status;
    if (params.reason) filter.reason = params.reason;
    if (params.targetType) filter.targetType = params.targetType;

    // La tabla recibe la página y el total necesario para dibujar la paginación.
    const [reports, totalCount] = await Promise.all([
        Report.find(filter)
            .sort({ [sortBy]: sortOrder })
            .skip(skip)
            .limit(limit)
            .populate('reporterId', 'name email avatarUrl')
            .populate('targetId', 'title name'),
        Report.countDocuments(filter)
    ]);

    const activityReports = reports.filter((r) => r.targetType === 'ACTIVITY');
    const userReports = reports.filter((r) => r.targetType === 'USER');

    await Promise.all([Report.populate(activityReports, { path: 'targetId', select: 'title', model: 'Activity' }), Report.populate(userReports, { path: 'targetId', select: 'name', model: 'User' })]);

    return {
        data: reports,
        totalDocs: totalCount,
        totalPages: Math.ceil(totalCount / limit),
        currentPage: page
    };
};

// Actualiza los datos de revisión de un reporte.
export const updateReport = (reportId: string, data: Partial<IReport>) => {
    return Report.findOne({ _id: reportId, deleted: false }).then(async (report) => {
        if (!report) return null;
        Object.assign(report, data);
        return report.save();
    });
};

// Archiva un reporte sin quitarlo de la base de datos.
export const softDeleteReport = (reportId: string) => {
    return Report.findByIdAndUpdate(reportId, { deleted: true, deletedAt: new Date() }, { new: true });
};

// Archiva varios reportes en una sola operación.
export const bulkSoftDeleteReports = (ids: string[]) => {
    return Report.updateMany({ _id: { $in: ids } }, { $set: { deleted: true, deletedAt: new Date() } });
};

// Elimina un reporte de forma definitiva.
export const hardDeleteReport = (reportId: string) => {
    return Report.findByIdAndDelete(reportId);
};

// Elimina varios reportes de forma definitiva.
export const bulkHardDeleteReports = (ids: string[]) => {
    return Report.deleteMany({ _id: { $in: ids } });
};

export default {
    createReport,
    getReportById,
    getAllReportsPaginated,
    updateReport,
    softDeleteReport,
    bulkSoftDeleteReports,
    hardDeleteReport,
    bulkHardDeleteReports
};

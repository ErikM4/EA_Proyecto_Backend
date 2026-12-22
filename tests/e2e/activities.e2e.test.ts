import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { clearTestDb, connectTestDb, disconnectTestDb, seedUser } from '../helpers/db';

const app = createApp();

const loginAs = async (email: string, password: string): Promise<string> => {
    const res = await request(app).post('/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body.token as string;
};

describe('E2E — Activities Lifecycle & Participation', () => {
    beforeAll(async () => {
        await connectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    it('flujo completo: crear actividad -> listar -> inscribirse otro usuario -> consultar /joined -> salir -> actualizar -> eliminar', async () => {
        await seedUser({
            name: 'Admin',
            email: 'admin@example.com',
            password: 'Password123!',
            role: 'ADMIN'
        });
        await seedUser({
            name: 'Creator User',
            email: 'creator@example.com',
            password: 'Password123!',
            role: 'USER'
        });
        await seedUser({
            name: 'Participant User',
            email: 'participant@example.com',
            password: 'Password123!',
            role: 'USER'
        });

        const adminToken = await loginAs('admin@example.com', 'Password123!');
        const creatorToken = await loginAs('creator@example.com', 'Password123!');
        const participantToken = await loginAs('participant@example.com', 'Password123!');

        // 1. Admin crea categoría SPORT / BASKETBALL
        const catRes = await request(app)
            .post('/categories')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
                name: 'Deporte',
                slug: 'SPORT',
                subcategories: [{ name: 'Baloncesto', slug: 'BASKETBALL' }]
            });
        expect(catRes.status).toBe(201);

        // 2. Creator crea una actividad con coordenadas explícitas (sin depender de geocoding externo)
        const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        const end = new Date(Date.now() + 26 * 60 * 60 * 1000).toISOString();

        const createRes = await request(app)
            .post('/activities')
            .set('Authorization', `Bearer ${creatorToken}`)
            .send({
                title: 'Pachanga 3v3 E2E',
                description: 'Partido de prueba end-to-end',
                category: 'SPORT',
                subcategory: 'BASKETBALL',
                modality: 'CASUAL',
                location: {
                    type: 'Point',
                    coordinates: [1.7254, 41.2241],
                    addressName: 'Pistas Campus UPC, Castelldefels',
                    isStoreLocation: false
                },
                schedule: {
                    startTime: start,
                    endTime: end
                },
                capacity: {
                    minParticipants: 2,
                    maxParticipants: 6
                },
                pricing: {
                    price: 0
                }
            });

        expect(createRes.status).toBe(201);
        const activityId = createRes.body.activity._id as string;
        expect(activityId).toBeTruthy();

        // 3. Listado de actividades contiene la recién creada
        const listRes = await request(app)
            .get('/activities?category=SPORT')
            .set('Authorization', `Bearer ${participantToken}`);
        expect(listRes.status).toBe(200);
        expect(listRes.body.data.some((a: { _id: string }) => a._id === activityId)).toBe(true);

        // 4. Otro usuario se inscribe en la actividad
        const joinRes = await request(app)
            .post(`/activities/${activityId}/participants`)
            .set('Authorization', `Bearer ${participantToken}`);
        expect(joinRes.status).toBe(200);

        // Inscribirse dos veces -> 409
        const dupJoinRes = await request(app)
            .post(`/activities/${activityId}/participants`)
            .set('Authorization', `Bearer ${participantToken}`);
        expect(dupJoinRes.status).toBe(409);

        // 5. Verificar que aparece en /activities/joined
        const joinedRes = await request(app)
            .get('/activities/joined')
            .set('Authorization', `Bearer ${participantToken}`);
        expect(joinedRes.status).toBe(200);
        expect(joinedRes.body.activities.some((a: { _id: string }) => a._id === activityId)).toBe(true);

        // 6. Cancelar inscripción
        const leaveRes = await request(app)
            .delete(`/activities/${activityId}/participants`)
            .set('Authorization', `Bearer ${participantToken}`);
        expect(leaveRes.status).toBe(200);

        // 7. Creator actualiza el título
        const updateRes = await request(app)
            .put(`/activities/${activityId}`)
            .set('Authorization', `Bearer ${creatorToken}`)
            .send({ title: 'Pachanga 3v3 E2E (Actualizada)' });
        expect(updateRes.status).toBe(200);
        expect(updateRes.body.activity.title).toBe('Pachanga 3v3 E2E (Actualizada)');

        // 8. Admin archiva, restaura y elimina definitivamente
        const softDeleteRes = await request(app)
            .patch(`/activities/${activityId}/soft-delete`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(softDeleteRes.status).toBe(204);

        const restoreRes = await request(app)
            .patch(`/activities/${activityId}/restore`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(restoreRes.status).toBe(200);

        const hardDeleteRes = await request(app)
            .delete(`/activities/${activityId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(hardDeleteRes.status).toBe(204);

        const notFoundRes = await request(app)
            .get(`/activities/${activityId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(notFoundRes.status).toBe(404);
    });
});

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

describe('E2E — Categories CRUD & Permissions', () => {
    beforeAll(async () => {
        await connectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    it('exige autenticación (401) y rol ADMIN para mutaciones (403)', async () => {
        const unauthRes = await request(app).get('/categories');
        expect(unauthRes.status).toBe(401);

        await seedUser({
            name: 'Normal User',
            email: 'user@example.com',
            password: 'Password123!',
            role: 'USER'
        });
        const userToken = await loginAs('user@example.com', 'Password123!');

        const forbiddenRes = await request(app)
            .post('/categories')
            .set('Authorization', `Bearer ${userToken}`)
            .send({
                name: 'Deporte',
                slug: 'SPORT',
                subcategories: [{ name: 'Baloncesto', slug: 'BASKETBALL' }]
            });
        expect(forbiddenRes.status).toBe(403);
    });

    it('ciclo completo ADMIN: crear -> listar -> detalle -> añadir subcategoría -> actualizar -> soft-delete -> restore -> hard-delete', async () => {
        await seedUser({
            name: 'Admin User',
            email: 'admin@example.com',
            password: 'Password123!',
            role: 'ADMIN'
        });
        const adminToken = await loginAs('admin@example.com', 'Password123!');
        const authHeader = { Authorization: `Bearer ${adminToken}` };

        // 1. Crear categoría
        const createRes = await request(app)
            .post('/categories')
            .set(authHeader)
            .send({
                name: 'Deporte',
                slug: 'SPORT',
                subcategories: [{ name: 'Baloncesto', slug: 'BASKETBALL' }]
            });
        expect(createRes.status).toBe(201);
        const categoryId = createRes.body.category._id as string;
        expect(categoryId).toBeTruthy();

        // 2. Listar paginado
        const listRes = await request(app).get('/categories').set(authHeader);
        expect(listRes.status).toBe(200);
        expect(listRes.body.data.some((c: { _id: string }) => c._id === categoryId)).toBe(true);

        // 3. Leer detalle
        const getRes = await request(app).get(`/categories/${categoryId}`).set(authHeader);
        expect(getRes.status).toBe(200);
        expect(getRes.body.category.slug).toBe('SPORT');

        // 4. Añadir subcategoría
        const subRes = await request(app)
            .post(`/categories/${categoryId}/subcategories`)
            .set(authHeader)
            .send({ name: 'Running', slug: 'RUNNING' });
        expect(subRes.status).toBe(200);
        expect(subRes.body.category.subcategories).toHaveLength(2);

        // 5. Actualizar categoría
        const updateRes = await request(app)
            .put(`/categories/${categoryId}`)
            .set(authHeader)
            .send({ name: 'Deportes y Aire Libre' });
        expect(updateRes.status).toBe(200);
        expect(updateRes.body.category.name).toBe('Deportes y Aire Libre');

        // 6. Soft-delete
        const softDeleteRes = await request(app)
            .patch(`/categories/${categoryId}/soft-delete`)
            .set(authHeader);
        expect(softDeleteRes.status).toBe(204);

        // 7. Restore
        const restoreRes = await request(app)
            .patch(`/categories/${categoryId}/restore`)
            .set(authHeader);
        expect(restoreRes.status).toBe(200);
        expect(restoreRes.body.category.deleted).toBe(false);

        // 8. Hard-delete -> 204 y luego GET -> 404
        const hardDeleteRes = await request(app)
            .delete(`/categories/${categoryId}`)
            .set(authHeader);
        expect(hardDeleteRes.status).toBe(204);

        const afterDeleteRes = await request(app).get(`/categories/${categoryId}`).set(authHeader);
        expect(afterDeleteRes.status).toBe(404);
    });
});

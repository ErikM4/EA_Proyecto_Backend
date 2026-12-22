import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { clearTestDb, connectTestDb, disconnectTestDb, seedUser } from '../helpers/db';
import { expectResponseMatchesOpenApi } from '../helpers/openapi';

const app = createApp();

describe('Contract — API Responses vs OpenAPI Schema', () => {
    beforeAll(async () => {
        await connectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    it('GET /ping cumple el contrato OpenAPI (200)', async () => {
        const res = await request(app).get('/ping');
        expect(res.status).toBe(200);
        await expectResponseMatchesOpenApi('get', '/ping', res);
    });

    it('endpoints de /auth cumplen el contrato OpenAPI (201, 409, 422, 200, 401, 403, 204)', async () => {
        const agent = request.agent(app);

        // Register 201
        const registerRes = await agent.post('/auth/register').send({
            name: 'Contract User',
            email: 'contract.user@example.com',
            password: 'Password123!'
        });
        expect(registerRes.status).toBe(201);
        await expectResponseMatchesOpenApi('post', '/auth/register', registerRes);

        // Register duplicate 409
        const dupRes = await agent.post('/auth/register').send({
            name: 'Contract User',
            email: 'contract.user@example.com',
            password: 'Password123!'
        });
        expect(dupRes.status).toBe(409);
        await expectResponseMatchesOpenApi('post', '/auth/register', dupRes);

        // Register invalid 422
        const invalidRes = await agent.post('/auth/register').send({
            name: 'A',
            email: 'invalid-email',
            password: '123'
        });
        expect(invalidRes.status).toBe(422);
        await expectResponseMatchesOpenApi('post', '/auth/register', invalidRes);

        // Login 401
        const badLoginRes = await agent.post('/auth/login').send({
            email: 'contract.user@example.com',
            password: 'WrongPassword!'
        });
        expect(badLoginRes.status).toBe(401);
        await expectResponseMatchesOpenApi('post', '/auth/login', badLoginRes);

        // Login 200
        const loginRes = await agent.post('/auth/login').send({
            email: 'contract.user@example.com',
            password: 'Password123!'
        });
        expect(loginRes.status).toBe(200);
        await expectResponseMatchesOpenApi('post', '/auth/login', loginRes);

        // Backoffice login 403 para USER
        const forbiddenBoRes = await request(app).post('/auth/backoffice/login').send({
            email: 'contract.user@example.com',
            password: 'Password123!'
        });
        expect(forbiddenBoRes.status).toBe(403);
        await expectResponseMatchesOpenApi('post', '/auth/backoffice/login', forbiddenBoRes);

        // Refresh 200 con cookie y 401 sin cookie
        const refreshOk = await agent.post('/auth/refresh');
        expect(refreshOk.status).toBe(200);
        await expectResponseMatchesOpenApi('post', '/auth/refresh', refreshOk);

        const refreshUnauth = await request(app).post('/auth/refresh');
        expect(refreshUnauth.status).toBe(401);
        await expectResponseMatchesOpenApi('post', '/auth/refresh', refreshUnauth);

        // Logout 204
        const logoutRes = await agent
            .post('/auth/logout')
            .set('Authorization', `Bearer ${loginRes.body.token}`);
        expect(logoutRes.status).toBe(204);
        await expectResponseMatchesOpenApi('post', '/auth/logout', logoutRes);
    });

    it('endpoints de /categories y /activities cumplen el contrato OpenAPI', async () => {
        await seedUser({
            name: 'Contract Admin',
            email: 'contract.admin@example.com',
            password: 'Password123!',
            role: 'ADMIN'
        });
        const loginRes = await request(app).post('/auth/backoffice/login').send({
            email: 'contract.admin@example.com',
            password: 'Password123!'
        });
        expect(loginRes.status).toBe(200);
        await expectResponseMatchesOpenApi('post', '/auth/backoffice/login', loginRes);

        const authHeader = { Authorization: `Bearer ${loginRes.body.token}` };

        // Categories: 401 sin token, 201 create, 200 list, 200 get, 204 delete, 404 not found
        const catUnauth = await request(app).get('/categories');
        expect(catUnauth.status).toBe(401);
        await expectResponseMatchesOpenApi('get', '/categories', catUnauth);

        const catCreate = await request(app)
            .post('/categories')
            .set(authHeader)
            .send({
                name: 'Deporte',
                slug: 'SPORT',
                subcategories: [{ name: 'Baloncesto', slug: 'BASKETBALL' }]
            });
        expect(catCreate.status).toBe(201);
        await expectResponseMatchesOpenApi('post', '/categories', catCreate);

        const catId = catCreate.body.category._id as string;

        const catList = await request(app).get('/categories').set(authHeader);
        expect(catList.status).toBe(200);
        await expectResponseMatchesOpenApi('get', '/categories', catList);

        const catGet = await request(app).get(`/categories/${catId}`).set(authHeader);
        expect(catGet.status).toBe(200);
        await expectResponseMatchesOpenApi('get', '/categories/{categoryId}', catGet);

        // Activities: 400 invalid ID, 201 create, 200 list, 200 get, 204 delete, 404 not found
        const actBadId = await request(app).get('/activities/invalid-id').set(authHeader);
        expect(actBadId.status).toBe(400);
        await expectResponseMatchesOpenApi('get', '/activities/{activityId}', actBadId);

        const actCreate = await request(app)
            .post('/activities')
            .set(authHeader)
            .send({
                title: 'Actividad Contrato',
                description: 'Prueba de contrato OpenAPI',
                category: 'SPORT',
                subcategory: 'BASKETBALL',
                modality: 'CASUAL',
                location: {
                    type: 'Point',
                    coordinates: [1.7254, 41.2241],
                    addressName: 'Campus UPC',
                    isStoreLocation: false
                },
                schedule: {
                    startTime: new Date(Date.now() + 86_400_000).toISOString(),
                    endTime: new Date(Date.now() + 90_000_000).toISOString()
                },
                capacity: { minParticipants: 2, maxParticipants: 6 },
                pricing: { price: 0 }
            });
        expect(actCreate.status).toBe(201);
        await expectResponseMatchesOpenApi('post', '/activities', actCreate);

        const actId = actCreate.body.activity._id as string;

        const actList = await request(app).get('/activities').set(authHeader);
        expect(actList.status).toBe(200);
        await expectResponseMatchesOpenApi('get', '/activities', actList);

        const actGet = await request(app).get(`/activities/${actId}`).set(authHeader);
        expect(actGet.status).toBe(200);
        await expectResponseMatchesOpenApi('get', '/activities/{activityId}', actGet);

        const actDel = await request(app).delete(`/activities/${actId}`).set(authHeader);
        expect(actDel.status).toBe(204);
        await expectResponseMatchesOpenApi('delete', '/activities/{activityId}', actDel);

        const actNotFound = await request(app).get(`/activities/${actId}`).set(authHeader);
        expect(actNotFound.status).toBe(404);
        await expectResponseMatchesOpenApi('get', '/activities/{activityId}', actNotFound);
    });
});

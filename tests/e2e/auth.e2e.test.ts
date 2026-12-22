import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { clearTestDb, connectTestDb, disconnectTestDb, seedUser } from '../helpers/db';

const app = createApp();

describe('E2E — Health & Auth', () => {
    beforeAll(async () => {
        await connectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    it('GET /ping responde 200 con { hello: "world" }', async () => {
        const res = await request(app).get('/ping');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ hello: 'world' });
    });

    it('flujo completo: register -> login -> refresh con cookie -> logout -> refresh rechazado', async () => {
        const agent = request.agent(app);

        // 1. Registro
        const registerRes = await agent.post('/auth/register').send({
            name: 'Erik Test',
            email: 'erik.e2e@example.com',
            password: 'Password123!'
        });

        expect(registerRes.status).toBe(201);
        expect(registerRes.body.user).toMatchObject({
            name: 'Erik Test',
            email: 'erik.e2e@example.com',
            role: 'USER'
        });
        expect(registerRes.body.user.password).toBeUndefined();
        expect(registerRes.body.user.refreshTokenHash).toBeUndefined();

        // 2. Registro duplicado -> 409
        const dupRes = await agent.post('/auth/register').send({
            name: 'Erik Duplicate',
            email: 'erik.e2e@example.com',
            password: 'Password123!'
        });
        expect(dupRes.status).toBe(409);

        // 3. Login correcto -> 200 + token + cookie refreshToken
        const loginRes = await agent.post('/auth/login').send({
            email: 'erik.e2e@example.com',
            password: 'Password123!'
        });

        expect(loginRes.status).toBe(200);
        expect(typeof loginRes.body.token).toBe('string');
        expect(loginRes.body.user.email).toBe('erik.e2e@example.com');
        const setCookie = loginRes.headers['set-cookie'];
        expect(Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie)).toContain('refreshToken=');

        // 4. Refresh usando la cookie guardada en el agent
        const refreshRes = await agent.post('/auth/refresh');
        expect(refreshRes.status).toBe(200);
        expect(typeof refreshRes.body.token).toBe('string');

        // 5. Logout -> 204 e invalida el refresh token
        const logoutRes = await agent
            .post('/auth/logout')
            .set('Authorization', `Bearer ${loginRes.body.token}`);
        expect(logoutRes.status).toBe(204);

        // 6. Tras logout, refresh debe fallar con 401
        const refreshAfterLogout = await agent.post('/auth/refresh');
        expect(refreshAfterLogout.status).toBe(401);
    });

    it('rechaza credenciales inválidas (401) y payload mal formado (422)', async () => {
        await seedUser({
            name: 'Ana',
            email: 'ana@example.com',
            password: 'Password123!'
        });

        const wrongPass = await request(app).post('/auth/login').send({
            email: 'ana@example.com',
            password: 'WrongPassword!'
        });
        expect(wrongPass.status).toBe(401);

        const invalidBody = await request(app).post('/auth/register').send({
            name: 'A',
            email: 'no-es-un-email',
            password: '123'
        });
        expect(invalidBody.status).toBe(422);
    });

    it('POST /auth/backoffice/login solo permite rol ADMIN (USER -> 403, ADMIN -> 200)', async () => {
        await seedUser({
            name: 'Normal User',
            email: 'user@example.com',
            password: 'Password123!',
            role: 'USER'
        });
        await seedUser({
            name: 'Admin User',
            email: 'admin@example.com',
            password: 'Password123!',
            role: 'ADMIN'
        });

        const userRes = await request(app).post('/auth/backoffice/login').send({
            email: 'user@example.com',
            password: 'Password123!'
        });
        expect(userRes.status).toBe(403);

        const adminRes = await request(app).post('/auth/backoffice/login').send({
            email: 'admin@example.com',
            password: 'Password123!'
        });
        expect(adminRes.status).toBe(200);
        expect(adminRes.body.user.role).toBe('ADMIN');
        expect(typeof adminRes.body.token).toBe('string');
    });
});

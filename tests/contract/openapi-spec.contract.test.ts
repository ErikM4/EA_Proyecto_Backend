import { describe, expect, it } from 'vitest';
import { getDereferencedSpec, validateOpenApiDocument } from '../helpers/openapi';

describe('Contract — OpenAPI 3.0 Specification Integrity', () => {
    it('el documento OpenAPI/Swagger generado es estructuralmente válido (OpenAPI 3.0)', async () => {
        const api = await validateOpenApiDocument();

        expect(api.info?.title).toBeTruthy();
        expect(api.info?.version).toBeTruthy();
    });

    it('documenta las rutas clave consumidas por los frontends (Web y Mobile)', async () => {
        const spec = await getDereferencedSpec();
        const documentedPaths = Object.keys(spec.paths || {});

        const requiredPaths = [
            '/ping',
            '/auth/register',
            '/auth/login',
            '/auth/backoffice/login',
            '/auth/refresh',
            '/auth/logout',
            '/users',
            '/categories',
            '/categories/{categoryId}',
            '/activities',
            '/activities/{activityId}',
            '/activities/{activityId}/participants',
            '/activities/joined'
        ];

        for (const route of requiredPaths) {
            expect(documentedPaths, `Falta documentar ${route} en OpenAPI`).toContain(route);
        }
    });

    it('el esquema público User nunca expone campos sensibles (password, refreshTokenHash)', async () => {
        const spec = await getDereferencedSpec();
        const userProps = spec.components?.schemas?.User?.properties ?? {};

        expect(userProps._id).toBeDefined();
        expect(userProps.email).toBeDefined();
        expect(userProps.role).toBeDefined();
        expect(userProps.password).toBeUndefined();
        expect(userProps.refreshTokenHash).toBeUndefined();
    });
});

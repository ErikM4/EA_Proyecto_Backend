import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import SwaggerParser from '@apidevtools/swagger-parser';
import type { Response } from 'supertest';
import { expect } from 'vitest';
import swaggerDocument from '../../src/config/swagger';

type OpenApiSpec = {
    openapi: string;
    paths: Record<string, Record<string, { responses?: Record<string, any> }>>;
    components?: {
        schemas?: Record<string, any>;
        responses?: Record<string, any>;
    };
};

let dereferencedSpecPromise: Promise<OpenApiSpec> | null = null;

const ajv = new Ajv({
    allErrors: true,
    strict: false
});
addFormats(ajv);

export const validateOpenApiDocument = async () => {
    const clone = structuredClone(swaggerDocument) as any;
    return SwaggerParser.validate(clone);
};

export const getDereferencedSpec = async (): Promise<OpenApiSpec> => {
    if (!dereferencedSpecPromise) {
        const clone = structuredClone(swaggerDocument) as any;
        dereferencedSpecPromise = SwaggerParser.dereference(clone) as Promise<OpenApiSpec>;
    }
    return dereferencedSpecPromise;
};

export const expectResponseMatchesOpenApi = async (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    pathTemplate: string,
    res: Response
) => {
    const spec = await getDereferencedSpec();
    const pathItem = spec.paths?.[pathTemplate];
    expect(pathItem, `La ruta ${pathTemplate} no está documentada en OpenAPI`).toBeDefined();

    const operation = pathItem[method.toLowerCase()];
    expect(
        operation,
        `El método ${method.toUpperCase()} ${pathTemplate} no está documentado en OpenAPI`
    ).toBeDefined();

    const statusKey = String(res.status);
    const responseSpec = operation.responses?.[statusKey];
    expect(
        responseSpec,
        `El código HTTP ${statusKey} en ${method.toUpperCase()} ${pathTemplate} no está documentado en OpenAPI`
    ).toBeDefined();

    if (res.status === 204) {
        expect(res.text).toBe('');
        return;
    }

const convertOpenApiNullable = (schema: any): any => {
    if (!schema || typeof schema !== 'object') return schema;
    if (Array.isArray(schema)) return schema.map(convertOpenApiNullable);

    const copy: Record<string, any> = {};
    for (const [key, value] of Object.entries(schema)) {
        if (key === 'nullable') continue;
        copy[key] = convertOpenApiNullable(value);
    }

    if (schema.nullable === true && typeof copy.type === 'string') {
        copy.type = [copy.type, 'null'];
    }
    return copy;
};

    const jsonSchema = responseSpec.content?.['application/json']?.schema;
    if (jsonSchema) {
        const validate = ajv.compile(convertOpenApiNullable(jsonSchema));
        const valid = validate(res.body);
        expect(
            valid,
            `Contrato OpenAPI incumplido en ${method.toUpperCase()} ${pathTemplate} (${statusKey}):\n` +
                `${JSON.stringify(validate.errors, null, 2)}\nBody recibido:\n${JSON.stringify(res.body, null, 2)}`
        ).toBe(true);
    }
};

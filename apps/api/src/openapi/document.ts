import { z } from 'zod';
import type { AnyRoute } from '../http/route.js';
import { APP_VERSION } from '../modules/system/system.routes.js';

type JsonObject = Record<string, unknown>;

function toJsonSchema(schema: z.ZodType, io: 'input' | 'output'): JsonObject {
  return z.toJSONSchema(schema, { target: 'draft-2020-12', io, unrepresentable: 'any' });
}

const errorSchema: JsonObject = {
  type: 'object',
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        details: {},
        requestId: { type: 'string' },
      },
    },
  },
};

/** OpenAPI 3.1 document generated from the route registry (single source of truth). */
export function buildOpenApiDocument(routes: readonly AnyRoute[]): JsonObject {
  const paths: Record<string, Record<string, JsonObject>> = {};

  for (const route of routes) {
    const path = route.path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
    const parameters: JsonObject[] = [];
    for (const [location, schema] of [
      ['query', route.query],
      ['path', route.params],
    ] as const) {
      if (!schema) continue;
      const json = toJsonSchema(schema, 'input');
      const props = (json.properties ?? {}) as Record<string, JsonObject>;
      const required = new Set((json.required as string[] | undefined) ?? []);
      for (const [name, propSchema] of Object.entries(props)) {
        parameters.push({
          name,
          in: location,
          required: location === 'path' || required.has(name),
          schema: propSchema,
        });
      }
    }

    const security = route.access.kind === 'public' ? [] : [{ sessionCookie: [], csrfToken: [] }];
    const description =
      route.access.kind === 'permission'
        ? `Requires permission \`${route.access.permission}\`.`
        : route.access.kind === 'session'
          ? 'Requires a signed-in session.'
          : 'Public endpoint.';

    paths[path] ??= {};
    paths[path][route.method] = {
      summary: route.summary,
      description,
      tags: route.tags,
      security,
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(route.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: toJsonSchema(route.body, 'input') } },
            },
          }
        : {}),
      responses: {
        '200': {
          description: 'Success',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { data: route.response ? toJsonSchema(route.response, 'output') : {} },
              },
            },
          },
        },
        default: { description: 'Error', content: { 'application/json': { schema: errorSchema } } },
      },
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'BusinessOS API',
      version: APP_VERSION,
      description:
        'Internal API for SHM Technologies BusinessOS. All money values are strings with two decimals.',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: {
        sessionCookie: { type: 'apiKey', in: 'cookie', name: 'bos_session' },
        csrfToken: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
      },
    },
    paths,
  };
}

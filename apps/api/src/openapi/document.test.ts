import { describe, expect, it } from 'vitest';
import { allRoutes } from '../routes.js';
import { buildOpenApiDocument } from './document.js';

describe('OpenAPI document', () => {
  it('documents every route', () => {
    const doc = buildOpenApiDocument(allRoutes) as {
      openapi: string;
      paths: Record<string, Record<string, unknown>>;
    };
    expect(doc.openapi).toBe('3.1.0');
    for (const r of allRoutes) {
      expect(doc.paths[r.path]?.[r.method], `${r.method} ${r.path}`).toBeDefined();
    }
  });
});

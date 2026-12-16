import { writeFileSync } from 'node:fs';
import { allRoutes } from '../routes.js';
import { buildOpenApiDocument } from './document.js';

// Writes the OpenAPI document to docs/openapi.json (run: npm run openapi -w @businessos/server).
const target = new URL('../../../docs/openapi.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(buildOpenApiDocument(allRoutes), null, 2)}\n`);
console.log(`Wrote ${target.pathname}`);

/**
 * OpenAPI specification and Swagger UI endpoint tests.
 */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from './helpers/app';

const app = buildTestApp();

describe('OpenAPI documentation endpoints', () => {
  it('GET / advertises both Swagger UI and the OpenAPI JSON spec', async () => {
    const res = await request(app).get('/').expect('Content-Type', /json/);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      docs: '/api-docs',
      docsJson: '/api-docs.json',
    });
  });

  it('GET /api-docs.json serves a machine-readable OpenAPI 3.0 document', async () => {
    const res = await request(app).get('/api-docs.json').expect('Content-Type', /json/);

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.0');
    expect(res.body.info).toMatchObject({
      title: expect.any(String),
      version: expect.any(String),
    });
    expect(res.body.paths).toBeTypeOf('object');
    expect(Object.keys(res.body.paths).length).toBeGreaterThan(0);
    expect(res.body.paths).toHaveProperty('/health/live');
  });

  it('GET /api-docs/ continues to serve Swagger UI HTML', async () => {
    const res = await request(app).get('/api-docs/').expect('Content-Type', /html/);

    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger-ui');
  });
});

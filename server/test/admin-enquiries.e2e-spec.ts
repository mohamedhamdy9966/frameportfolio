import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/setup-app';

/**
 * The authenticated admin flow, end-to-end.
 *
 * The main e2e suite leaves ADMIN_API_KEY at whatever `.env` provides, so it
 * can only assert that unauthenticated calls are refused. This suite pins a
 * known key (see setup-env-admin.ts) and proves the whole triage surface
 * actually works when a correct key is presented.
 */

interface Envelope<T = unknown> {
  success: boolean;
  data: T;
  meta?: Record<string, unknown>;
  error?: { code: string; message: string };
}

const bodyOf = <T = Record<string, unknown>>(response: {
  body: unknown;
}): Envelope<T> => response.body as Envelope<T>;

const KEY = process.env.ADMIN_API_KEY as string;

describe('Admin enquiries (e2e)', () => {
  let app: INestApplication<App>;
  let http: App;

  const enquiry = {
    name: 'Admin Flow Tester',
    email: 'admin-flow@company.com',
    projectType: 'Web platform or website',
    timeline: 'As soon as possible',
    budget: 'Standard budget',
    message: 'A lead used to exercise the admin triage endpoints.',
    source: 'admin-test',
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    http = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it('requires the configured key to list enquiries', async () => {
    await request(http)
      .get('/api/v1/enquiries')
      .set('x-api-key', KEY)
      .expect(200);

    await request(http)
      .get('/api/v1/enquiries')
      .set('x-api-key', 'wrong-key')
      .expect(401);
  });

  it('creates a lead, then lists, stats, reads and exports it', async () => {
    const created = await request(http)
      .post('/api/v1/enquiries')
      .send(enquiry)
      .expect(201);

    const id = bodyOf<{ id: string }>(created).data.id;
    expect(id).toBeDefined();

    // List includes it, newest first.
    const list = await request(http)
      .get('/api/v1/enquiries?limit=50')
      .set('x-api-key', KEY)
      .expect(200);

    const items = bodyOf<Array<{ id: string; source?: string }>>(list).data;
    const mine = items.find((item) => item.id === id);
    expect(mine).toBeDefined();
    expect(mine?.source).toBe('admin-test');

    // Stats counts it.
    const stats = await request(http)
      .get('/api/v1/enquiries/stats')
      .set('x-api-key', KEY)
      .expect(200);

    const statsData = bodyOf<{ total: number; stored: number }>(stats).data;
    expect(statsData.total).toBeGreaterThanOrEqual(1);
    expect(statsData.stored).toBeGreaterThanOrEqual(1);

    // Detail.
    const detail = await request(http)
      .get(`/api/v1/enquiries/${id}`)
      .set('x-api-key', KEY)
      .expect(200);

    expect(bodyOf<{ history: unknown[] }>(detail).data.history.length).toBe(1);

    // Mark read — new lead becomes read, follow-up still owed.
    const read = await request(http)
      .patch(`/api/v1/enquiries/${id}/read`)
      .set('x-api-key', KEY)
      .expect(200);

    expect(
      bodyOf<{ status: string; needsFollowUp: boolean }>(read).data,
    ).toMatchObject({ status: 'read', needsFollowUp: true });

    // Status change appends to history.
    const responded = await request(http)
      .patch(`/api/v1/enquiries/${id}/status`)
      .set('x-api-key', KEY)
      .send({ status: 'responded' })
      .expect(200);

    expect(
      bodyOf<{ history: Array<{ to: string }> }>(responded).data.history.map(
        (event) => event.to,
      ),
    ).toEqual(['created', 'read', 'responded']);

    // CSV export is served and escaped.
    const csv = await request(http)
      .get('/api/v1/enquiries/export')
      .set('x-api-key', KEY)
      .expect(200);

    const csvData = bodyOf<{ filename: string; content: string }>(csv).data;
    expect(csvData.filename).toMatch(/^enquiries-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(csvData.content).toContain('"email"');

    // Delete removes it.
    await request(http)
      .delete(`/api/v1/enquiries/${id}`)
      .set('x-api-key', KEY)
      .expect(200);

    await request(http)
      .get(`/api/v1/enquiries/${id}`)
      .set('x-api-key', KEY)
      .expect(404);
  });

  it('rejects an invalid status value', async () => {
    const created = await request(http)
      .post('/api/v1/enquiries')
      .send({ ...enquiry, email: 'status@company.com' })
      .expect(201);
    const id = bodyOf<{ id: string }>(created).data.id;

    const response = await request(http)
      .patch(`/api/v1/enquiries/${id}/status`)
      .set('x-api-key', KEY)
      .send({ status: 'not-a-status' })
      .expect(400);

    expect(bodyOf(response).error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an invalid sort order', async () => {
    const response = await request(http)
      .get('/api/v1/enquiries?sort=nonsense')
      .set('x-api-key', KEY)
      .expect(400);

    expect(bodyOf(response).error.code).toBe('VALIDATION_ERROR');
  });
});

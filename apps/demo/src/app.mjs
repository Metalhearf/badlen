import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../api/dist/app.module.js';
import { applyRequestPipeline } from '../../api/dist/common/request-pipeline.js';
import { FetchAdapter } from './fetch-adapter.mjs';

/** The real AppModule behind an adapter with no server: resolves to the function that answers a request. */
export async function bootApi() {
  const adapter = new FetchAdapter();
  const app = await NestFactory.create(AppModule, adapter, { logger: ['warn', 'error'] });
  applyRequestPipeline(app);
  await app.init();
  return (request) => adapter.handle(request);
}

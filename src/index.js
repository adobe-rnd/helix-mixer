/*
 * Copyright 2025 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import { acmeChallenge } from './acme.js';
import { resolveConfig } from './config.js';
import { resolveCustomDomain } from './dns.js';
import handler from './handler.js';
import { logRequest, note } from './log.js';
import { REQUEST_DEADLINE } from './timeouts.js';
import { errorResponse, getEffectiveDomain, isCustomDomain } from './util.js';

/**
 * @param {import("@cloudflare/workers-types").ExecutionContext} ectx
 * @param {Request} req the HTTP request object
 * @param {Env} env
 * @param {{ requestId?: string }} [invocation] invocation info from the edge adapter
 * @returns {Promise<Context>}
 */
export async function makeContext(ectx, req, env, invocation = {}) {
  /** @type {Context} */
  // @ts-ignore
  const now = Date.now();
  const ctx = {
    executionContext: ectx,
    // fields for the request log, see logRequest()
    summary: { start: now, url: req.url },
    // all subrequests together must finish within the overall deadline
    deadline: now + REQUEST_DEADLINE,
    // Fastly trace ID (from the adapter) or Cloudflare ray ID, to correlate logs
    requestId: invocation?.requestId || req.headers.get('cf-ray') || req.headers.get('x-request-id') || '-',
  };
  // @ts-ignore
  ctx.attributes = {};
  ctx.env = env;
  ctx.url = new URL(req.url);
  if (isCustomDomain(ctx.url, req)) {
    const effectiveDomain = getEffectiveDomain(req);
    const networkOrigin = await resolveCustomDomain(effectiveDomain, ctx.requestId);
    if (networkOrigin) {
      note(ctx, { networkOrigin });
      ctx.url.host = networkOrigin;
    } else {
      console.warn(`Failed to resolve custom domain ${ctx.url.hostname}`);
    }
  }
  ctx.log = console;
  ctx.CERT = {};
  try {
    Object.entries(env).forEach(([k, v]) => {
      if (k.startsWith('CERT_')) {
        ctx.CERT[k.slice('CERT_'.length)] = v;
      }
    });
  } catch {
    // ignore
  }
  if (!Object.keys(ctx.CERT).length) {
    // Fallback for non-enumerable env proxies (e.g., helix-deploy plugin-edge adapters)
    ctx.CERT = new Proxy({}, {
      get: (_, prop) => env[`CERT_${String(prop)}`],
    });
  }
  ctx.info = {
    subdomain: ctx.url.hostname.split('.')[0],
    method: req.method,
    body: req.body,
    headers: Object.fromEntries(
      [...req.headers.entries()]
        .map(([k, v]) => [k.toLowerCase(), v]),
    ),
  };
  return ctx;
}

/**
 * @param {Context} ctx
 * @param {Request} request
 * @param {object} context
 * @returns {Promise<Response>}
 */
async function route(ctx, request, context) {
  const { pathname } = new URL(request.url);
  if (request.method === 'GET' && pathname.startsWith('/.well-known/acme-challenge/')) {
    return acmeChallenge(request, context);
  }

  try {
    const config = await resolveConfig(ctx);
    ctx.config = config;
    if (!config) {
      return errorResponse(404, 'config not found');
    }

    return await handler(ctx);
  } catch (e) {
    if (e.response) {
      // expected errors, incl. 502 for upstream timeouts and failures
      return e.response;
    }
    // anything else is a bug in the mixer
    ctx.log.error(e, e.stack);
    return errorResponse(500, 'internal server error');
  }
}

/**
 * Universal entrypoint used by helix-deploy edge adapters and Cloudflare.
 * @param {Request} request
 * @param {object} context
 */
export async function main(request, context = {}) {
  const env = context.env || {};
  const pctx = context.executionContext || {};
  const ctx = await makeContext(pctx, request, env, context.invocation);
  const response = await route(ctx, request, context);
  logRequest(ctx, response);
  return response;
}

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

import { redactHeaders } from './util.js';

/**
 * Request header that enables verbose logging (all headers, redacted) for one request.
 */
export const DEBUG_HEADER = 'x-mixer-debug';

/** Incoming request headers included in the request log. */
const REQUEST_HEADERS = [
  'x-forwarded-host',
  'x-byo-cdn-type',
  'x-push-invalidation',
  'if-modified-since',
  'if-none-match',
  'user-agent',
];

/** Backend response headers included in the request log. */
const BACKEND_RESPONSE_HEADERS = [
  'content-type',
  'content-encoding',
  'cf-cache-status',
  'location',
  'x-error',
];

/** Response headers included in the request log. */
const RESPONSE_HEADERS = [
  'x-error',
  'x-inline-error',
];

/**
 * @param {Headers|Record<string, string>} headers
 * @param {string[]} names
 * @returns {Record<string, string>}
 */
export function pickHeaders(headers, names) {
  /** @type {Record<string, string>} */
  const picked = {};
  names.forEach((name) => {
    const value = typeof headers?.get === 'function'
      ? headers.get(name)
      // @ts-ignore
      : headers?.[name];
    if (value) {
      picked[name] = value;
    }
  });
  return picked;
}

/**
 * @param {Pick<Context, 'info'>} ctx
 * @returns {boolean}
 */
export function isDebug(ctx) {
  return !!ctx.info?.headers?.[DEBUG_HEADER];
}

/**
 * Adds fields to the request log written by {@link logRequest}.
 * @param {Partial<Context>} ctx
 * @param {Record<string, unknown>} fields
 */
export function note(ctx, fields) {
  ctx.summary = Object.assign(ctx.summary ?? {}, fields);
}

/**
 * Records a backend fetch for the request log.
 * @param {Context} ctx
 * @param {URL} url
 * @param {Record<string, string>} requestHeaders
 * @param {Response} response
 */
export function noteBackend(ctx, url, requestHeaders, response) {
  note(ctx, {
    backend: {
      url: url.toString(),
      status: response.status,
      headers: pickHeaders(response.headers, BACKEND_RESPONSE_HEADERS),
      ...(isDebug(ctx) ? {
        requestHeaders: redactHeaders(requestHeaders),
        responseHeaders: redactHeaders(Object.fromEntries(response.headers)),
      } : {}),
    },
  });
}

/**
 * Counts an inline (fragment, header or footer) subrequest for the request log.
 * @param {Context} ctx
 */
export function noteInline(ctx) {
  note(ctx, { inlines: (ctx.summary?.inlines ?? 0) + 1 });
}

/**
 * Writes a single log entry for the request: the incoming request, the resolved
 * backend, the backend response and the response sent. Errors and warnings are
 * logged separately, where they happen.
 * @param {Context} ctx
 * @param {Response} response
 */
export function logRequest(ctx, response) {
  const { config, info, summary = {} } = ctx;
  const { start, ...fields } = summary;
  const debug = isDebug(ctx);
  ctx.log.info({
    requestId: ctx.requestId,
    method: info.method,
    headers: debug
      ? redactHeaders(info.headers)
      : pickHeaders(info.headers, REQUEST_HEADERS),
    ...(config ? {
      siteKey: config.siteKey,
      // no matching glob means the default backend
      pattern: config.pattern ?? 'default',
    } : {}),
    ...fields,
    status: response.status,
    responseHeaders: debug
      ? redactHeaders(Object.fromEntries(response.headers))
      : pickHeaders(response.headers, RESPONSE_HEADERS),
    ...(typeof start === 'number' ? { duration: Date.now() - start } : {}),
  });
}

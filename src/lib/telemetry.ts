import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import type { ErrorEvent, EventHint } from '@sentry/node';

type SentryModule = typeof import('@sentry/node');

const SENTRY_DSN =
  'https://2693fb36d15f1a707be672d1b51b819c@o1196146.ingest.us.sentry.io/4510880227000320';

let telemetryEnabled = false;
let sentry: SentryModule | undefined;

function getConfigPath(): string {
  const home = process.env.HOME || homedir();
  return join(home, '.linq', 'config.json');
}

function readTelemetrySetting(): boolean | undefined {
  try {
    const raw = readFileSync(getConfigPath(), 'utf-8');
    const config = JSON.parse(raw);
    return config.telemetry;
  } catch {
    return undefined;
  }
}

function getCliVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require('../../package.json');
    return pkg.version || 'unknown';
  } catch {
    return 'unknown';
  }
}

function isOptedOut(): boolean {
  // Env var check: LINQ_TELEMETRY=0 or LINQ_TELEMETRY=false
  const envVal = process.env.LINQ_TELEMETRY;
  if (envVal === '0' || envVal === 'false') return true;

  // Config file check
  const setting = readTelemetrySetting();
  if (setting === false) return true;

  return false;
}

export function isTelemetryEnabled(): boolean {
  return telemetryEnabled;
}

/**
 * Report only the error class and stack, not the message.
 */
function redactErrorEvent(event: ErrorEvent, hint: EventHint): ErrorEvent {
  delete event.message;
  delete event.logentry;
  delete event.extra;

  for (const exception of event.exception?.values ?? []) {
    const message = exception.value ?? '';
    const frames = exception.stacktrace?.frames;
    if (exception.stacktrace && frames) {
      // error.stack starts with the message, so a message line shaped like
      // "at foo (bar)" gets parsed as a frame.
      exception.stacktrace.frames = frames.filter(
        (frame) => !frame.filename || !message.includes(frame.filename)
      );
    }
    exception.value = '[redacted]';
  }

  // Strip any potentially sensitive data from breadcrumbs
  for (const breadcrumb of event.breadcrumbs ?? []) {
    if (breadcrumb.data) {
      delete breadcrumb.data.token;
      delete breadcrumb.data.phone;
    }
  }

  // oclif errors all report the name "Error"; the class says which one it was.
  const original = hint.originalException;
  const reported = event.exception?.values?.at(-1);
  if (reported && original instanceof Error) {
    reported.type = original.constructor.name;
  }

  return event;
}

export interface TelemetryOptions {
  environment?: string;
}

export async function initTelemetry(options?: TelemetryOptions): Promise<void> {
  if (isOptedOut()) {
    telemetryEnabled = false;
    return;
  }

  telemetryEnabled = true;

  sentry = await import('@sentry/node');

  sentry.init({
    dsn: SENTRY_DSN,
    sendDefaultPii: false,
    release: `linq-cli@${getCliVersion()}`,
    environment: options?.environment || process.env.NODE_ENV || 'production',
    // Minimal performance sampling — just enough to track command usage
    tracesSampleRate: 1.0,
    // Automatic breadcrumbs carry a category. Keep only our own.
    beforeBreadcrumb: (breadcrumb) => (breadcrumb.category ? null : breadcrumb),
    beforeSend: redactErrorEvent,
  });

  sentry.setTag('os', process.platform);
  sentry.setTag('arch', process.arch);
  sentry.setTag('node', process.version);
}

let activeSpan: { setStatus(status: { code: number }): void; end(): void } | undefined;

export function startCommandSpan(commandId: string): void {
  if (!telemetryEnabled || !sentry) return;
  activeSpan = sentry.startInactiveSpan({
    name: commandId,
    op: 'command.run',
    forceTransaction: true,
  });
}

export function finishCommandSpan(status?: 'ok' | 'error'): void {
  if (!telemetryEnabled || !activeSpan) return;
  if (status) {
    activeSpan.setStatus({ code: status === 'ok' ? 1 : 2 });
  }
  activeSpan.end();
  activeSpan = undefined;
}

export function captureError(error: unknown): void {
  if (!telemetryEnabled || !sentry) return;
  sentry.captureException(error);
}

export async function shutdown(timeout = 200): Promise<void> {
  if (!telemetryEnabled || !sentry) return;
  await sentry.close(timeout);
}

export function setTag(key: string, value: string): void {
  if (!telemetryEnabled || !sentry) return;
  sentry.setTag(key, value);
}

export function setContext(name: string, context: Record<string, unknown>): void {
  if (!telemetryEnabled || !sentry) return;
  sentry.setContext(name, context);
}

export function recordDistribution(
  name: string,
  value: number,
  unit?: string,
  attributes?: Record<string, string>,
): void {
  if (!telemetryEnabled || !sentry) return;
  sentry.metrics.distribution(name, value, { unit, attributes });
}

export function addBreadcrumb(
  message: string,
  data?: Record<string, unknown>,
): void {
  if (!telemetryEnabled || !sentry) return;
  sentry.addBreadcrumb({ message, data, level: 'info' });
}

type Span = ReturnType<SentryModule['startInactiveSpan']>;

export function startChildSpan(name: string, op: string): Span | undefined {
  if (!telemetryEnabled || !sentry) return undefined;
  return sentry.startInactiveSpan({ name, op });
}

export function finishChildSpan(
  span: Span | undefined,
  status?: 'ok' | 'error',
): void {
  if (!span) return;
  if (status) {
    span.setStatus({ code: status === 'ok' ? 1 : 2 });
  }
  span.end();
}

/**
 * Returns whether the first-run telemetry notice should be shown.
 * This is true when the telemetry key has never been set in config.
 */
export function shouldShowTelemetryNotice(): boolean {
  return readTelemetrySetting() === undefined;
}

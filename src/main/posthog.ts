import { PostHog } from 'posthog-node';
import { app } from 'electron';
import store from './store/store';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import { maskUserPaths } from './utils/mask-user-paths';

const POSTHOG_API_KEY = 'phc_pUseDLhd2V6C8Dv2ASg8Awx76S1AdI2Lzi2DiaieHEJ';
const POSTHOG_HOST = 'https://eu.i.posthog.com';

let posthogClient: PostHog | null = null;
let distinctId: string = '';

function getDistinctId(): string {
  let id = store.get('posthog_distinct_id') as string | undefined;
  if (!id) {
    id = crypto.randomUUID();
    store.set('posthog_distinct_id', id);
  }
  return id;
}

export function isAnalyticsEnabled(): boolean {
  const enabled = store.get('analyticsEnabled');
  return enabled !== false;
}

export function setAnalyticsEnabled(enabled: boolean): void {
  store.set('analyticsEnabled', enabled);
  store.set('analyticsOptOut', !enabled);
  console.log(`[PostHog] Analytics ${enabled ? 'enabled' : 'disabled'}`);
}

export function initPosthog(): void {
  if (
    store.get('analyticsEnabled') === false &&
    store.get('analyticsOptOut') !== true
  ) {
    store.set('analyticsEnabled', true);
  }
  try {
    posthogClient = new PostHog(POSTHOG_API_KEY, {
      host: POSTHOG_HOST,
      flushAt: 5,
      flushInterval: 10000,
      enableExceptionAutocapture: true,
      before_send: (event) => {
        if (!event || !isAnalyticsEnabled()) return null;
        return { ...event, properties: maskUserPaths(event.properties) };
      },
    });

    distinctId = getDistinctId();
  } catch (error) {
    console.error('[PostHog] Init failed:', error);
  }
}

export function identifyUser(): void {
  if (!posthogClient || !isAnalyticsEnabled()) return;

  try {
    posthogClient.identify({
      distinctId,
      properties: {
        app_name: 'MOSAIC',
        app_version: app.getVersion(),
        platform: process.platform,
      },
    });
  } catch (error) {
    console.error('[PostHog] Identify failed:', error);
  }
}

export interface HardwareReport {
  app_version: string;
  os: string;
  arch: string;
  cpu: string;
  gpu: string;
  ram_gb: number;
  locale: string;
}

function getOsName(): string {
  if (process.platform === 'win32') return os.version();
  if (process.platform === 'darwin') {
    return `macOS ${process.getSystemVersion()}`;
  }
  try {
    const release = fs.readFileSync('/etc/os-release', 'utf8');
    return /^PRETTY_NAME="?([^"\n]+)/m.exec(release)?.[1] ?? 'Linux';
  } catch {
    return 'Linux';
  }
}

async function getGpuName(): Promise<string> {
  try {
    const info = (await Promise.race([
      app.getGPUInfo('complete'),
      new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
    ])) as any;
    const renderer: string = info?.auxAttributes?.glRenderer ?? '';
    return (
      info?.gpuDevice?.find((gpu: any) => gpu.active)?.deviceString ||
      /^ANGLE \([^,]+, (.+?)(?: \(0x| Direct3D|,)/.exec(renderer)?.[1] ||
      renderer ||
      'unknown'
    );
  } catch {
    return 'unknown';
  }
}

async function getHardwareReport(): Promise<HardwareReport> {
  return {
    app_version: app.getVersion(),
    os: getOsName(),
    arch: process.arch,
    cpu: os.cpus()[0]?.model.trim() || 'unknown',
    gpu: await getGpuName(),
    ram_gb: Math.round(os.totalmem() / 1024 ** 3),
    locale: app.getLocale(),
  };
}

export async function getHardwareReportPreview(): Promise<
  HardwareReport & { id: string }
> {
  return { ...(await getHardwareReport()), id: distinctId };
}

async function sendHardwareReport(): Promise<boolean> {
  if (!posthogClient || !isAnalyticsEnabled()) return false;

  try {
    const report = await getHardwareReport();
    captureEvent('hardware_report', { ...report });
    await posthogClient.flush();
    store.set('hardwareReportVersion', report.app_version);
    return true;
  } catch (error) {
    console.error('[PostHog] Hardware report failed:', error);
    return false;
  }
}

export function acceptHardwareReport(): Promise<boolean> {
  setAnalyticsEnabled(true);
  store.set('hardwareReportConsent', true);
  return sendHardwareReport();
}

export async function sendHardwareReportOnNewVersion(): Promise<void> {
  if (store.get('hardwareReportConsent') !== true) return;
  if (store.get('hardwareReportVersion') === app.getVersion()) return;
  await sendHardwareReport();
}

export function captureEvent(
  eventName: string,
  properties: Record<string, any> = {},
): void {
  if (!posthogClient || !isAnalyticsEnabled()) return;

  try {
    posthogClient.capture({
      distinctId,
      event: eventName,
      properties: {
        app_version: app.getVersion(),
        platform: process.platform,
        ...properties,
      },
    });
  } catch (error) {
    console.error('[PostHog] Capture failed:', error);
  }
}

export function captureError(
  error: Error | string,
  context: Record<string, any> = {},
): void {
  if (!posthogClient || !isAnalyticsEnabled()) return;

  try {
    const errorObj = typeof error === 'string' ? new Error(error) : error;

    posthogClient.captureException(errorObj, distinctId, {
      app_version: app.getVersion(),
      platform: process.platform,
      source: context.source || 'main',
      ...context,
    });
  } catch (captureErr) {
    console.error('[PostHog] Error capture failed:', captureErr);
  }
}

export async function shutdownPosthog(): Promise<void> {
  if (!posthogClient) return;

  try {
    await posthogClient.shutdown();
  } catch (error) {
    console.error('[PostHog] Shutdown failed:', error);
  }
}

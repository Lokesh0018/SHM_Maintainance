export interface SystemStatus {
  api: { status: 'ok'; version: string; environment: string; uptimeSeconds: number };
  database: { status: 'ok' | 'error'; latencyMs: number | null };
  serverTime: string;
  businessDate: string;
  financialYear: string;
}

import { Router } from 'express';
import type { XyzProxyService } from '../services/xyz-proxy.service.js';
import type { WmsProxyService } from '../services/wms-proxy.service.js';
import type { EnvironmentSyncService } from '../services/environment-sync.service.js';
import type { SourceHealthTracker } from '../services/source-health.js';

export const createHealthRouter = (dependencies?: {
  xyz: XyzProxyService;
  wms: WmsProxyService;
  environmentSync: EnvironmentSyncService;
  weatherConfigured: boolean;
  sources?: SourceHealthTracker;
}): Router => {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'marine-chart-engine',
      supportsEncryptedCharts: false,
    });
  });

  router.get('/diagnostics', (_req, res) => {
    res.json({
      status: 'ok',
      checkedAt: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      weatherConfigured: dependencies?.weatherConfigured ?? false,
      environmentSync: dependencies?.environmentSync.snapshot() ?? { enabled: false, running: false },
      sources: dependencies?.sources?.snapshot() ?? [],
      xyzProviders: dependencies?.xyz.diagnostics() ?? [],
      wmsProviders: dependencies?.wms.diagnostics() ?? [],
    });
  });

  return router;
};

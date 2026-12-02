import express, { type Express } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { errorHandlerMiddleware } from './src/server/middleware/errorHandler.ts';
import { requestLoggerMiddleware } from './src/server/middleware/requestLogger.ts';
import { createAnnouncementRouter } from './src/server/routes/announcementRoutes.ts';
import { createAttendanceRouter } from './src/server/routes/attendanceRoutes.ts';
import { createAuthRouter } from './src/server/routes/authRoutes.ts';
import { createEmployeeRouter } from './src/server/routes/employeeRoutes.ts';
import { createLeaveRouter } from './src/server/routes/leaveRoutes.ts';
import { createNotificationRouter } from './src/server/routes/notificationRoutes.ts';
import { createOrganizationRouter } from './src/server/routes/organizationRoutes.ts';
import { createPayrollRouter } from './src/server/routes/payrollRoutes.ts';
import { createPerformanceRouter } from './src/server/routes/performanceRoutes.ts';
import { createReportingRouter } from './src/server/routes/reportingRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createHrmApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
    next();
  });
  app.use(express.json({ limit: '512kb' }));
  app.use(requestLoggerMiddleware);

  // Modular REST API Routers (Auth + 9 Core HRM Domains)
  app.use(createAuthRouter());
  app.use(createEmployeeRouter());
  app.use(createAttendanceRouter());
  app.use(createLeaveRouter());
  app.use(createPayrollRouter());
  app.use(createOrganizationRouter());
  app.use(createPerformanceRouter());
  app.use(createAnnouncementRouter());
  app.use(createNotificationRouter());
  app.use(createReportingRouter());

  // Structured 404 for unknown API paths
  app.use('/api/*', (req, res) => {
    res.status(404).json({
      success: false,
      error: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`,
      code: 'ENDPOINT_NOT_FOUND',
      timestamp: new Date().toISOString(),
    });
  });

  app.use(errorHandlerMiddleware);
  return app;
}

export async function startServer(): Promise<void> {
  const app = createHrmApp();
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed) return next();
        const code = transformed.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled */',
          )
          .replace(
            'throw new SendBeforeConnectError("send was called before connect")',
            'return',
          )
          .replace(
            'throw new SendBeforeConnectError("invoke was called before connect")',
            'return',
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(code);
      } catch (err) {
        return next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Re-attach centralized error handler after Vite/static routes if needed
  app.use(errorHandlerMiddleware);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KaryaNusa HRM server listening on http://0.0.0.0:${PORT}`);
  });
}

const isMainEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainEntry && process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error('Failed to start KaryaNusa HRM server:', err);
    process.exit(1);
  });
}

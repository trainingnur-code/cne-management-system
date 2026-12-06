/**
 * ============================================================================
 * LOCAL DEVELOPMENT & HOSTING SERVER (Express + Vite Middleware)
 * ============================================================================
 * ARCHITECTURE:
 * - Frontend SPA: React + Vite (Cloudflare Pages static hosting in production)
 * - Single Authoritative Backend: Google Apps Script (Code.gs + Reports.gs)
 * - Gemini AI MCQ Generation: Directly executed inside Google Apps Script (UrlFetchApp)
 *
 * This server.ts serves the Vite dev server during local development on port 3000
 * and serves the production static build in containerized environments.
 * ============================================================================
 */

import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';

// Safely load local .env variables into process.env if available in Node runtime
try {
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile();
  }
} catch {
  // .env file is optional in containerized environments where env vars are injected directly
}

// Support CLI --port argument (e.g. npm run dev --port 3000), falling back to process.env.PORT or 3000
function getPort(): number {
  const portIndex = process.argv.indexOf('--port');
  if (portIndex !== -1 && process.argv[portIndex + 1]) {
    const p = Number(process.argv[portIndex + 1]);
    if (!isNaN(p) && p > 0) return p;
  }
  if (process.env.DEFAULT_APP_PORT) {
    const p = Number(process.env.DEFAULT_APP_PORT);
    if (!isNaN(p) && p > 0) return p;
  }
  if (process.env.PORT) {
    const p = Number(process.env.PORT);
    if (!isNaN(p) && p > 0) return p;
  }
  return 3000;
}

const PORT = getPort();

async function startServer() {
  const app = express();
  app.use(express.json());

  // Safe JSON error handling middleware for malformed request bodies
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({
        success: false,
        errorCode: 'INVALID_REQUEST',
        message: 'Invalid JSON payload in request body.'
      });
    }
    next(err);
  });

  // Guarantee application/json header & CORS for /api routes
  app.use('/api', (req, res, next) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept, X-Requested-With');
    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }
    next();
  });

  // Container & Cloud Run health check endpoints
  app.get('/health', (req, res) => {
    res.status(200).send('OK');
  });

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'CNE Management System API',
      timestamp: new Date().toISOString()
    });
  });

  // Catch-all route for unhandled /api calls to prevent HTML fall-through
  app.use('/api', (req, res) => {
    res.status(404).json({
      success: false,
      errorCode: 'NOT_FOUND',
      message: 'API endpoint not found.'
    });
  });

  const distPath = path.join(process.cwd(), 'dist');
  const distIndexHtml = path.join(distPath, 'index.html');
  const isProduction = process.env.NODE_ENV === 'production';

  // In production environments with built assets, serve static build directly
  if (isProduction && fs.existsSync(distIndexHtml)) {
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (fs.existsSync(distIndexHtml)) {
        res.sendFile(distIndexHtml, (err) => {
          if (err) next(err);
        });
      } else {
        res.status(503).send('Application build is updating. Please refresh in a moment.');
      }
    });
  } else {
    // Initialize Vite asynchronously so port 3000 and health checks bind immediately
    const vitePromise = createViteServer({
      server: { middlewareMode: true, host: '0.0.0.0', port: PORT, hmr: false },
      appType: 'spa'
    });
    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
      process.exit(1);
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`CNE Management System server running on http://0.0.0.0:${PORT}`);
  });

  // Graceful shutdown on Cloud Run container termination signals
  const shutdown = () => {
    console.log('Received termination signal. Closing server...');
    server.close(() => {
      console.log('HTTP server closed.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer();

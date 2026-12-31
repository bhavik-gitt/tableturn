import {api} from "./modules/auth/routes.js";
import "./modules/orders/routes.js";
import { health } from './modules/health/routes.js';
import express from 'express';
import { fileURLToPath } from 'node:url';

export const app = express();
app.disable('x-powered-by');

app.use('/api/v1/health', health);
app.use("/api/v1",express.json({limit:"24kb"}),api);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// After npm run build, one Render service hosts the UI and API.
app.use(express.static(fileURLToPath(new URL('../../web/dist/', import.meta.url))));

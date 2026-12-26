import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { connectDB, getDBStatus } from './config/db.js';
import authRoutes from './routes/auth.js';
import profileRoutes from './routes/profile.js';
import evalRoutes from './routes/eval.js';
import restaurantRoutes from './routes/restaurants.js';
import cartRoutes from './routes/cart.js';
import orderRoutes from './routes/orders.js';
import genieRoutes from './routes/genie.js';
import { requireAuth } from './middleware/auth.js';
import { handleMcpRequest } from './mcp/transport.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// Trust Render / reverse-proxy headers so req.ip works accurately for rate limiting
app.set('trust proxy', 1);

// Middleware
app.use(
  cors({
    origin: FRONTEND_URL,
    credentials: true,
  })
);
app.use(express.json());

// Health check route
app.get('/api/health', (req, res) => {
  const database = getDBStatus();

  res.status(200).json({
    status: 'ok',
    service: 'Twiggy Genie API',
    database,
    timestamp: new Date().toISOString(),
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/eval', evalRoutes);
app.use('/api/restaurants', restaurantRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/genie', genieRoutes);

// Authenticated Streamable HTTP MCP endpoint
app.all('/mcp', requireAuth, handleMcpRequest);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    status: 'error',
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

// Basic error handler
app.use((err, req, res, next) => {
  console.error('Server error:', err.message);
  res.status(err.status || 500).json({
    status: 'error',
    message: err.message || 'Internal server error',
  });
});

async function startServer() {
  await connectDB();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy Genie backend running on port ${PORT}`);
    console.log(`Health endpoint: http://localhost:${PORT}/api/health`);
  });
}

startServer();

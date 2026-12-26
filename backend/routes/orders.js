import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  cancelOrder,
  getOrderById,
  listOrders,
  placeOrder,
  previewOrder,
} from '../services/orderService.js';

const router = express.Router();

router.use(requireAuth);

// POST /api/orders/preview
router.post('/preview', async (req, res, next) => {
  try {
    const preview = await previewOrder(req.user, req.body || {});
    res.status(200).json(preview);
  } catch (error) {
    next(error);
  }
});

// POST /api/orders/place
router.post('/place', async (req, res, next) => {
  try {
    const order = await placeOrder(req.user, req.body || {});
    res.status(201).json({ order });
  } catch (error) {
    next(error);
  }
});

// GET /api/orders
router.get('/', async (req, res, next) => {
  try {
    const result = await listOrders(req.user);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

// GET /api/orders/:orderId/stream (lightweight SSE live tracking; polling remains as fallback)
router.get('/:orderId/stream', async (req, res, next) => {
  let timer = null;
  let closed = false;

  const cleanup = () => {
    closed = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  try {
    const initial = await getOrderById(req.user, req.params.orderId);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendOrder = (order) => {
      if (closed || res.writableEnded) return;
      res.write(`event: order_status\ndata: ${JSON.stringify({ order })}\n\n`);
    };

    sendOrder(initial);

    if (initial.status === 'DELIVERED' || initial.status === 'CANCELLED') {
      cleanup();
      return res.end();
    }

    req.on('close', cleanup);

    timer = setInterval(async () => {
      if (closed) return;
      try {
        const latest = await getOrderById(req.user, req.params.orderId);
        sendOrder(latest);
        if (latest.status === 'DELIVERED' || latest.status === 'CANCELLED') {
          cleanup();
          if (!res.writableEnded) res.end();
        }
      } catch {
        cleanup();
        if (!res.writableEnded) res.end();
      }
    }, 5000);
  } catch (error) {
    cleanup();
    if (!res.headersSent) {
      return next(error);
    }
    if (!res.writableEnded) res.end();
  }
});

// GET /api/orders/:orderId
router.get('/:orderId', async (req, res, next) => {
  try {
    const order = await getOrderById(req.user, req.params.orderId);
    res.status(200).json({ order });
  } catch (error) {
    next(error);
  }
});

// POST /api/orders/:orderId/cancel
router.post('/:orderId/cancel', async (req, res, next) => {
  try {
    const order = await cancelOrder(req.user, req.params.orderId);
    res.status(200).json({ order });
  } catch (error) {
    next(error);
  }
});

export default router;

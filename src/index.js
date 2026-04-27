import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import authRoutes from './routes/authRoutes.js';
import savedRoutes from './routes/savedRoutes.js';
import flightRoutes from './routes/flightRoutes.js';
import operatorRoutes from './routes/operatorRoutes.js';
import charterRoutes from './routes/charterRoutes.js';
import contactRoutes from './routes/contactRoutes.js';
import quoteInvoiceRoutes from './routes/quoteInvoiceRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import aircraftRoutes from './routes/aircraftRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import path from 'path';
import { fileURLToPath } from 'url';
// import { setupVite } from './vite.js';
import { serveStatic } from './static.js';

dotenv.config();

const app = express();
const httpServer = createServer(app);
const port = process.env.PORT || 5000;

app.use(cors({
  origin: ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:5173', 'http://127.0.0.1:5173'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use('/uploads', express.static(path.resolve(__dirname, '..', 'uploads')));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Request logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    if (req.path.startsWith('/api')) {
      console.log(`${new Date().toLocaleTimeString()} [express] ${req.method} ${req.path} ${res.statusCode} in ${duration}ms`);
    }
  });
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/saved-routes', savedRoutes);
app.use('/api/flights', flightRoutes);
app.use('/api/operators', operatorRoutes);
app.use('/api/bookings', charterRoutes);
app.use('/api/quotes', quoteInvoiceRoutes);
app.use('/api/invoices', quoteInvoiceRoutes);
app.use('/api/quotes-invoices', quoteInvoiceRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/aircraft', aircraftRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/upload', uploadRoutes);

app.get('/api/payments/config', (req, res) => {
  res.json({ publicKey: 'pk_test_placeholder' });
});

(async () => {
  if (process.env.NODE_ENV === 'production') {
    serveStatic(app);
  }

  // Global Error Handler
  app.use((err, req, res, next) => {
    console.error(`[error] ${new Date().toLocaleTimeString()}:`, err);
    const status = err.status || 500;
    res.status(status).json({
      message: err.message || 'Internal Server Error',
      error: process.env.NODE_ENV === 'development' ? err : {}
    });
  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`${new Date().toLocaleTimeString()} [express] serving on port ${port}`);
  });
})();

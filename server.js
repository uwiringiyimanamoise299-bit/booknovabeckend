const express = require('express');
const cors = require('cors');
const path = require('path');
const compression = require('compression');
require('dotenv').config();

const { errorHandler, notFound } = require('./middleware/errorHandler');
const { cacheMiddleware } = require('./middleware/cache');

const app = express();

// Compression - compress all responses
app.use(compression({ level: 6, threshold: 512 }));

// CORS
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '7d' }));

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'BookNOVA API is running', version: '1.0.0' });
});

// Cache stats endpoint (admin only in production)
app.get('/api/cache-stats', (req, res) => {
  const { getCacheStats } = require('./middleware/cache');
  res.json(getCacheStats());
});

// Routes - cache public GET endpoints
app.use('/auth', require('./routes/auth'));
app.use('/hotels', cacheMiddleware(30), require('./routes/hotels'));
app.use('/bookings', require('./routes/bookings'));
app.use('/payments', require('./routes/payments'));
app.use('/reviews', cacheMiddleware(30), require('./routes/reviews'));
app.use('/social', require('./routes/social'));
app.use('/activity', require('./routes/activity'));
app.use('/messages', require('./routes/messages'));
app.use('/dashboard', require('./routes/dashboard'));
app.use('/destinations', cacheMiddleware(300), require('./routes/destinations'));
app.use('/upload', require('./routes/upload'));
app.use('/ai', require('./routes/ai'));
app.use('/translate', require('./routes/translate'));
app.use('/registration', require('./routes/registration'));
app.use('/admin-approval', require('./routes/admin-approval'));
app.use('/escrow', require('./routes/escrow'));
app.use('/wallet', require('./routes/wallet'));
app.use('/disputes', require('./routes/disputes'));
app.use('/services', require('./routes/services'));
app.use('/inventory', require('./routes/inventory'));
app.use('/employees', require('./routes/employees'));
app.use('/support', require('./routes/support'));
app.use('/subscriptions', require('./routes/subscriptions'));
app.use('/advertisements', require('./routes/advertisements'));

// Error handling
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`BookNOVA API server running on port ${PORT}`);
});

module.exports = app;

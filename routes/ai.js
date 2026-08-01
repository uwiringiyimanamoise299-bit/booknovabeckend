const express = require('express');
const pool = require('../config/database');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// POST /ai/chat
router.post('/chat', authenticate, async (req, res, next) => {
  try {
    const { message, context } = req.body;
    const lowerMsg = (message || '').toLowerCase();

    let reply = "I'm your BookNOVA AI assistant. I can help you find hotels, plan trips, and more. What would you like to know?";

    if (lowerMsg.includes('hotel') || lowerMsg.includes('recommend')) {
      const [hotels] = await pool.query('SELECT name, city, rating, startingPrice FROM hotels ORDER BY rating DESC LIMIT 3');
      reply = `Here are our top-rated hotels:\n${hotels.map(h => `${h.name} in ${h.city} - $${h.startingPrice}/night (${h.rating} stars)`).join('\n')}`;
    } else if (lowerMsg.includes('deal') || lowerMsg.includes('discount')) {
      const [deals] = await pool.query('SELECT title, discount, code FROM deals WHERE validTo >= NOW() LIMIT 3');
      reply = deals.length > 0 ? `Current deals:\n${deals.map(d => `${d.title} - ${d.discount}% off (Code: ${d.code})`).join('\n')}` : 'No active deals right now. Check back soon!';
    } else if (lowerMsg.includes('book') || lowerMsg.includes('reservation')) {
      reply = "To make a reservation, search for hotels, select your dates and room, then proceed to checkout. Need help with anything specific?";
    } else if (lowerMsg.includes('cancel')) {
      reply = "You can cancel your booking from your dashboard. Go to My Bookings and click Cancel on the relevant booking. Free cancellation is available 48 hours before check-in.";
    } else if (lowerMsg.includes('price') || lowerMsg.includes('cheap')) {
      reply = "I can help you find the best prices! Use our search with price filters, or check our Deals section for current promotions.";
    }

    res.json({ reply, message: { role: 'assistant', content: reply } });
  } catch (err) { next(err); }
});

// GET /ai/recommendations/:userId
router.get('/recommendations/:userId', authenticate, async (req, res, next) => {
  try {
    const [hotels] = await pool.query(
      'SELECT h.*, u.name as ownerName FROM hotels h LEFT JOIN users u ON h.ownerId = u.id ORDER BY h.rating * (1 + LOG(h.reviewCount + 1)) DESC LIMIT 6'
    );
    res.json({ recommendations: hotels });
  } catch (err) { next(err); }
});

// GET /ai/predictions/:hotelId
router.get('/predictions/:hotelId', async (req, res, next) => {
  try {
    const [hotels] = await pool.query('SELECT startingPrice FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (hotels.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    const basePrice = hotels[0].startingPrice;
    const priceHistory = [];
    for (let i = 30; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      priceHistory.push({
        date: date.toISOString().split('T')[0],
        price: basePrice + (Math.random() - 0.5) * basePrice * 0.3
      });
    }

    const trend = Math.random() > 0.5 ? 'up' : 'down';
    res.json({
      prediction: {
        hotelId: req.params.hotelId,
        currentPrice: basePrice,
        predictedPrice: trend === 'up' ? basePrice * 1.15 : basePrice * 0.85,
        trend,
        confidence: Math.floor(Math.random() * 20 + 75),
        bestTimeToBook: trend === 'down' ? 'Wait 2-3 weeks' : 'Book now before prices rise',
        priceHistory,
      }
    });
  } catch (err) { next(err); }
});

// GET /ai/smart-search
router.get('/smart-search', async (req, res, next) => {
  try {
    const { query } = req.query;
    if (!query) return res.json({ suggestions: [] });

    const [hotels] = await pool.query(
      'SELECT id, name, city, country FROM hotels WHERE name LIKE ? OR city LIKE ? OR country LIKE ? LIMIT 5',
      [`%${query}%`, `%${query}%`, `%${query}%`]
    );

    res.json({ suggestions: hotels });
  } catch (err) { next(err); }
});

// POST /ai/trip-planner
router.post('/trip-planner', authenticate, async (req, res, next) => {
  try {
    const { destination, dates, budget, interests } = req.body;
    const [hotels] = await pool.query(
      'SELECT id, name, city, startingPrice, rating FROM hotels WHERE city LIKE ? ORDER BY rating DESC LIMIT 5',
      [`%${destination || 'Kigali'}%`]
    );

    res.json({
      plan: {
        destination: destination || 'Kigali',
        suggestedHotels: hotels,
        estimatedBudget: budget || 500,
        itinerary: [
          { day: 1, activity: 'Arrive and check into hotel', time: '14:00' },
          { day: 1, activity: 'Explore local area', time: '16:00' },
          { day: 2, activity: 'City tour and attractions', time: '09:00' },
          { day: 3, activity: 'Departure', time: '11:00' },
        ]
      }
    });
  } catch (err) { next(err); }
});

// GET /ai/reviews-summary/:hotelId
router.get('/reviews-summary/:hotelId', async (req, res, next) => {
  try {
    const [stats] = await pool.query(
      'SELECT AVG(rating) as avgRating, COUNT(*) as totalReviews, SUM(CASE WHEN rating >= 4 THEN 1 ELSE 0 END) as positive FROM reviews WHERE hotelId = ?',
      [req.params.hotelId]
    );
    const [breakdown] = await pool.query(
      'SELECT rating, COUNT(*) as count FROM reviews WHERE hotelId = ? GROUP BY rating ORDER BY rating DESC',
      [req.params.hotelId]
    );

    res.json({
      summary: {
        averageRating: stats[0].avgRating ? parseFloat(stats[0].avgRating).toFixed(1) : 0,
        totalReviews: stats[0].totalReviews,
        positivePercentage: stats[0].totalReviews > 0 ? ((stats[0].positive / stats[0].totalReviews) * 100).toFixed(0) : 0,
        breakdown,
      }
    });
  } catch (err) { next(err); }
});

// POST /ai/translate
router.post('/translate', authenticate, (req, res) => {
  const { text, targetLang } = req.body;
  res.json({ translatedText: text, sourceLang: 'en', targetLang: targetLang || 'fr' });
});

module.exports = router;

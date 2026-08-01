const express = require('express');
const pool = require('../config/database');

const router = express.Router();

// GET /destinations
router.get('/', async (req, res, next) => {
  try {
    const [destinations] = await pool.query('SELECT * FROM destinations ORDER BY hotelCount DESC');
    res.json({ destinations });
  } catch (err) { next(err); }
});

// GET /destinations/:id
router.get('/:id', async (req, res, next) => {
  try {
    const [destinations] = await pool.query('SELECT * FROM destinations WHERE id = ?', [req.params.id]);
    if (destinations.length === 0) return res.status(404).json({ error: 'Destination not found' });
    res.json({ destination: destinations[0] });
  } catch (err) { next(err); }
});

module.exports = router;

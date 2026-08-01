const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

// GET /active - public, active ads for display
router.get('/active', async (req, res, next) => {
  try {
    const { limit = 5 } = req.query;
    const [ads] = await pool.query(
      `SELECT a.*, h.name as hotelName, h.coverImage as hotelImage
       FROM advertisements a
       LEFT JOIN hotels h ON a.hotelId = h.id
       WHERE a.status = 'active' AND (a.startDate IS NULL OR a.startDate <= NOW()) AND (a.endDate IS NULL OR a.endDate >= NOW())
       ORDER BY a.createdAt DESC LIMIT ?`,
      [parseInt(limit)]
    );
    res.json({ ads });
  } catch (err) { next(err); }
});

router.get('/admin', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status } = req.query;
    let where = '1=1';
    let params = [];
    if (status) { where += ' AND a.status = ?'; params.push(status); }

    const [ads] = await pool.query(
      `SELECT a.*, h.name as hotelName, u.name as createdByName
       FROM advertisements a
       LEFT JOIN hotels h ON a.hotelId = h.id
       LEFT JOIN users u ON a.createdBy = u.id
       WHERE ${where} ORDER BY a.createdAt DESC`, params
    );

    const [totals] = await pool.query(
      `SELECT COALESCE(SUM(budget), 0) as totalBudget, COALESCE(SUM(spent), 0) as totalSpent,
              COALESCE(SUM(impressions), 0) as totalImpressions, COALESCE(SUM(clicks), 0) as totalClicks
       FROM advertisements`
    );

    res.json({ ads, totals: totals[0] });
  } catch (err) { next(err); }
});

router.post('/admin', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { name, type, budget, hotelId, targetUrl, imageUrl, startDate, endDate } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });

    const id = uuidv4();
    await pool.query(
      `INSERT INTO advertisements (id, hotelId, name, type, budget, status, startDate, endDate, targetUrl, imageUrl, createdBy)
       VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`,
      [id, hotelId || null, name, type || 'banner', budget || 0, startDate || null, endDate || null, targetUrl || null, imageUrl || null, req.user.id]
    );

    res.status(201).json({ message: 'Advertisement created', adId: id });
  } catch (err) { next(err); }
});

router.post('/admin/:id/status', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['active', 'paused', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const [ads] = await pool.query('SELECT * FROM advertisements WHERE id = ?', [req.params.id]);
    if (ads.length === 0) return res.status(404).json({ error: 'Advertisement not found' });

    await pool.query('UPDATE advertisements SET status = ?, updatedAt = NOW() WHERE id = ?', [status, req.params.id]);

    res.json({ message: `Advertisement ${status}` });
  } catch (err) { next(err); }
});

router.put('/admin/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { name, type, budget, hotelId, targetUrl, imageUrl, startDate, endDate } = req.body;
    const [ads] = await pool.query('SELECT * FROM advertisements WHERE id = ?', [req.params.id]);
    if (ads.length === 0) return res.status(404).json({ error: 'Advertisement not found' });

    await pool.query(
      `UPDATE advertisements SET name = COALESCE(?, name), type = COALESCE(?, type), budget = COALESCE(?, budget),
       hotelId = ?, targetUrl = COALESCE(?, targetUrl), imageUrl = COALESCE(?, imageUrl),
       startDate = ?, endDate = ?, updatedAt = NOW() WHERE id = ?`,
      [name || null, type || null, budget != null ? budget : null,
       hotelId !== undefined ? hotelId : ads[0].hotelId,
       targetUrl || null, imageUrl || null,
       startDate !== undefined ? startDate : null, endDate !== undefined ? endDate : null,
       req.params.id]
    );

    res.json({ message: 'Advertisement updated' });
  } catch (err) { next(err); }
});

router.delete('/admin/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [ads] = await pool.query('SELECT * FROM advertisements WHERE id = ?', [req.params.id]);
    if (ads.length === 0) return res.status(404).json({ error: 'Advertisement not found' });

    await pool.query('DELETE FROM advertisements WHERE id = ?', [req.params.id]);

    res.json({ message: 'Advertisement deleted' });
  } catch (err) { next(err); }
});

// GET /:id - get single ad (public)
router.get('/:id', async (req, res, next) => {
  try {
    const [ads] = await pool.query(
      'SELECT a.*, h.name as hotelName, h.coverImage as hotelImage FROM advertisements a LEFT JOIN hotels h ON a.hotelId = h.id WHERE a.id = ?',
      [req.params.id]
    );
    if (ads.length === 0) return res.status(404).json({ error: 'Advertisement not found' });
    res.json({ ad: ads[0] });
  } catch (err) { next(err); }
});

module.exports = router;

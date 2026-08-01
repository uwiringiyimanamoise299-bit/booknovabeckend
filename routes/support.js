const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.post('/', authenticate, async (req, res, next) => {
  try {
    const { subject, description, category, priority } = req.body;
    if (!subject) return res.status(400).json({ error: 'Subject is required' });

    const id = uuidv4();
    await pool.query(
      'INSERT INTO support_tickets (id, userId, subject, description, category, priority) VALUES (?, ?, ?, ?, ?, ?)',
      [id, req.user.id, subject, description || null, category || 'other', priority || 'medium']
    );

    res.status(201).json({ message: 'Ticket created', ticketId: id });
  } catch (err) { next(err); }
});

router.get('/my', authenticate, async (req, res, next) => {
  try {
    const [tickets] = await pool.query(
      'SELECT * FROM support_tickets WHERE userId = ? ORDER BY createdAt DESC', [req.user.id]
    );
    res.json({ tickets });
  } catch (err) { next(err); }
});

router.get('/admin', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status, priority } = req.query;
    let where = '1=1';
    let params = [];
    if (status) { where += ' AND t.status = ?'; params.push(status); }
    if (priority) { where += ' AND t.priority = ?'; params.push(priority); }

    const [tickets] = await pool.query(
      `SELECT t.*, u.name as userName, u.email as userEmail, u.avatar as userAvatar,
              a.name as assignedName
       FROM support_tickets t
       LEFT JOIN users u ON t.userId = u.id
       LEFT JOIN users a ON t.assignedTo = a.id
       WHERE ${where} ORDER BY t.createdAt DESC`, params
    );

    const [counts] = await pool.query(
      `SELECT status, COUNT(*) as count FROM support_tickets GROUP BY status`
    );
    const statusCounts = {};
    counts.forEach(c => { statusCounts[c.status] = c.count; });

    res.json({ tickets, statusCounts });
  } catch (err) { next(err); }
});

router.get('/admin/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [tickets] = await pool.query(
      `SELECT t.*, u.name as userName, u.email as userEmail
       FROM support_tickets t LEFT JOIN users u ON t.userId = u.id WHERE t.id = ?`, [req.params.id]
    );
    if (tickets.length === 0) return res.status(404).json({ error: 'Ticket not found' });

    const [messages] = await pool.query(
      `SELECT m.*, u.name as userName, u.avatar as userAvatar
       FROM support_ticket_messages m LEFT JOIN users u ON m.userId = u.id
       WHERE m.ticketId = ? ORDER BY m.createdAt ASC`, [req.params.id]
    );

    res.json({ ticket: tickets[0], messages });
  } catch (err) { next(err); }
});

router.post('/admin/:id/reply', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { message } = req.body;
    if (!message) return res.status(400).json({ error: 'Message is required' });

    const [tickets] = await pool.query('SELECT * FROM support_tickets WHERE id = ?', [req.params.id]);
    if (tickets.length === 0) return res.status(404).json({ error: 'Ticket not found' });

    const msgId = uuidv4();
    await pool.query(
      'INSERT INTO support_ticket_messages (id, ticketId, userId, message, isAdminReply) VALUES (?, ?, ?, ?, TRUE)',
      [msgId, req.params.id, req.user.id, message]
    );

    await pool.query('UPDATE support_tickets SET status = "in_progress", updatedAt = NOW() WHERE id = ?', [req.params.id]);

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuidv4(), tickets[0].userId, 'support', 'Support Ticket Update',
       `Your support ticket "${tickets[0].subject}" has received a response.`,
       JSON.stringify({ ticketId: req.params.id }), 'in_app']
    );

    res.json({ message: 'Reply sent' });
  } catch (err) { next(err); }
});

router.post('/admin/:id/resolve', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [tickets] = await pool.query('SELECT * FROM support_tickets WHERE id = ?', [req.params.id]);
    if (tickets.length === 0) return res.status(404).json({ error: 'Ticket not found' });

    await pool.query('UPDATE support_tickets SET status = "resolved", resolvedAt = NOW(), updatedAt = NOW() WHERE id = ?', [req.params.id]);

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuidv4(), tickets[0].userId, 'support', 'Ticket Resolved',
       `Your support ticket "${tickets[0].subject}" has been resolved.`,
       JSON.stringify({ ticketId: req.params.id }), 'in_app']
    );

    res.json({ message: 'Ticket resolved' });
  } catch (err) { next(err); }
});

router.post('/admin/:id/close', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [tickets] = await pool.query('SELECT * FROM support_tickets WHERE id = ?', [req.params.id]);
    if (tickets.length === 0) return res.status(404).json({ error: 'Ticket not found' });

    await pool.query('UPDATE support_tickets SET status = "closed", closedAt = NOW(), updatedAt = NOW() WHERE id = ?', [req.params.id]);

    res.json({ message: 'Ticket closed' });
  } catch (err) { next(err); }
});

module.exports = router;

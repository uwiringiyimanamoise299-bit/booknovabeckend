const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// GET /messages/conversations
router.get('/conversations', authenticate, async (req, res, next) => {
  try {
    const [conversations] = await pool.query(
      `SELECT t.otherUserId as conversationUserId,
              u.name as userName, u.avatar as userAvatar,
              t.lastMessage, t.lastMessageAt, t.isRead
       FROM (
         SELECT
           CASE WHEN m.senderId = ? THEN m.receiverId ELSE m.senderId END as otherUserId,
           m.content as lastMessage, m.createdAt as lastMessageAt, m.isRead
         FROM messages m
         WHERE m.senderId = ? OR m.receiverId = ?
         ORDER BY m.createdAt DESC
       ) t
       LEFT JOIN users u ON u.id = t.otherUserId
       GROUP BY t.otherUserId
       ORDER BY t.lastMessageAt DESC`,
      [req.user.id, req.user.id, req.user.id]
    );

    const unreadPromises = conversations.map((conv) =>
      pool.query(
        'SELECT COUNT(*) as count FROM messages WHERE senderId = ? AND receiverId = ? AND isRead = FALSE',
        [conv.conversationUserId, req.user.id]
      ).then(([rows]) => { conv.unreadCount = rows[0].count; })
    );
    await Promise.all(unreadPromises);

    res.json({ conversations });
  } catch (err) { next(err); }
});

// GET /messages/:conversationId (where conversationId is the other user's ID)
router.get('/:conversationId', authenticate, async (req, res, next) => {
  try {
    const otherUserId = req.params.conversationId;
    const [messages] = await pool.query(
      `SELECT m.id, m.senderId, m.receiverId, m.content, m.isRead, m.createdAt,
              u.name as senderName, u.avatar as senderAvatar
       FROM messages m LEFT JOIN users u ON m.senderId = u.id
       WHERE (m.senderId = ? AND m.receiverId = ?) OR (m.senderId = ? AND m.receiverId = ?)
       ORDER BY m.createdAt ASC
       LIMIT 100`,
      [req.user.id, otherUserId, otherUserId, req.user.id]
    );

    // Mark as read
    await pool.query('UPDATE messages SET isRead = TRUE WHERE senderId = ? AND receiverId = ? AND isRead = FALSE', [otherUserId, req.user.id]);

    res.json({ messages });
  } catch (err) { next(err); }
});

// POST /messages
router.post('/', authenticate, async (req, res, next) => {
  try {
    const { receiverId, content } = req.body;
    if (!receiverId || !content) return res.status(400).json({ error: 'receiverId and content are required' });

    const id = uuidv4();
    await pool.query('INSERT INTO messages (id, senderId, receiverId, content) VALUES (?, ?, ?, ?)', [id, req.user.id, receiverId, content]);

    // Send notification to receiver
    try {
      const [sender] = await pool.query('SELECT name FROM users WHERE id = ?', [req.user.id]);
      const senderName = sender.length > 0 ? sender[0].name : 'Someone';
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
        [uuidv4(), receiverId, 'message', 'New Message', `${senderName} sent you a message: "${content.substring(0, 80)}${content.length > 80 ? '...' : ''}"`, JSON.stringify({ senderId: req.user.id })]
      );
    } catch {}

    const [message] = await pool.query('SELECT m.*, u.name as senderName, u.avatar as senderAvatar FROM messages m LEFT JOIN users u ON m.senderId = u.id WHERE m.id = ?', [id]);
    res.status(201).json({ message: message[0] });
  } catch (err) { next(err); }
});

module.exports = router;

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/pending', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status } = req.query;
    let where = "h.status IN ('pending_review','pending_verification')";
    let params = [];
    if (status) { where = 'h.status = ?'; params.push(status); }

    const [hotels] = await pool.query(
      `SELECT h.*, u.name as ownerName, u.email as ownerEmail, u.phone as ownerPhone
       FROM hotels h LEFT JOIN users u ON h.ownerId = u.id
       WHERE ${where} ORDER BY h.createdAt DESC`, params
    );

    if (hotels.length > 0) {
      const hotelIds = hotels.map(h => h.id);
      const placeholders = hotelIds.map(() => '?').join(',');

      const [allDocs] = await pool.query(`SELECT * FROM hotel_documents WHERE hotelId IN (${placeholders})`, hotelIds);
      const docsMap = {};
      for (const doc of allDocs) {
        if (!docsMap[doc.hotelId]) docsMap[doc.hotelId] = [];
        docsMap[doc.hotelId].push(doc);
      }

      const [roomCounts] = await pool.query(
        `SELECT hotelId, COUNT(*) as count FROM rooms WHERE hotelId IN (${placeholders}) GROUP BY hotelId`,
        hotelIds
      );
      const countMap = {};
      for (const row of roomCounts) countMap[row.hotelId] = row.count;

      for (const h of hotels) {
        h.documents = docsMap[h.id] || [];
        h.roomCount = countMap[h.id] || 0;
      }
    }

    res.json({ hotels });
  } catch (err) { next(err); }
});

router.get('/:hotelId', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [hotels] = await pool.query(
      `SELECT h.*, u.name as ownerName, u.email as ownerEmail, u.phone as ownerPhone
       FROM hotels h LEFT JOIN users u ON h.ownerId = u.id WHERE h.id = ?`,
      [req.params.hotelId]
    );
    if (hotels.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    const hotel = hotels[0];
    if (hotel.amenities && typeof hotel.amenities === 'string') { try { hotel.amenities = JSON.parse(hotel.amenities); } catch { hotel.amenities = []; } }
    if (hotel.facilities && typeof hotel.facilities === 'string') { try { hotel.facilities = JSON.parse(hotel.facilities); } catch { hotel.facilities = []; } }
    if (hotel.services && typeof hotel.services === 'string') { try { hotel.services = JSON.parse(hotel.services); } catch { hotel.services = []; } }

    const [docs] = await pool.query('SELECT * FROM hotel_documents WHERE hotelId = ?', [hotel.id]);
    hotel.documents = docs;

    const [rooms] = await pool.query('SELECT * FROM rooms WHERE hotelId = ?', [hotel.id]);
    for (const room of rooms) {
      const [imgs] = await pool.query('SELECT * FROM room_images WHERE roomId = ?', [room.id]);
      room.images = imgs;
    }
    hotel.rooms = rooms;

    res.json({ hotel });
  } catch (err) { next(err); }
});

router.post('/:hotelId/approve', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id, ownerId, name FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    await pool.query('UPDATE hotels SET status = ?, isFeatured = TRUE, isVerified = TRUE, rejectionReason = NULL WHERE id = ?', ['active', req.params.hotelId]);
    await pool.query('UPDATE hotel_documents SET status = ? WHERE hotelId = ?', ['approved', req.params.hotelId]);

    if (existing[0].ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), existing[0].ownerId, 'hotel_approved', 'Hotel Approved!',
         `Congratulations! Your hotel "${existing[0].name}" has been approved and is now live on BookNOVA.`,
         JSON.stringify({ hotelId: req.params.hotelId }), 'in_app']
      );
    }

    res.json({ message: 'Hotel approved and is now live' });
  } catch (err) { next(err); }
});

router.post('/:hotelId/reject', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { reason } = req.body;
    const [existing] = await pool.query('SELECT id, ownerId, name FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    await pool.query('UPDATE hotels SET status = ?, rejectionReason = ? WHERE id = ?', ['rejected', reason || null, req.params.hotelId]);

    if (existing[0].ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), existing[0].ownerId, 'hotel_rejected', 'Hotel Registration Rejected',
         `Your hotel "${existing[0].name}" registration has been rejected.${reason ? ' Reason: ' + reason : ''}`,
         JSON.stringify({ hotelId: req.params.hotelId }), 'in_app']
      );
    }

    res.json({ message: 'Hotel rejected' });
  } catch (err) { next(err); }
});

router.post('/:hotelId/request-change', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { reason } = req.body;
    const [existing] = await pool.query('SELECT id, ownerId, name FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    await pool.query('UPDATE hotels SET status = ?, rejectionReason = ? WHERE id = ?', ['changes_requested', reason || null, req.params.hotelId]);

    if (existing[0].ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), existing[0].ownerId, 'hotel_changes', 'Changes Requested',
         `Please update your hotel "${existing[0].name}" registration.${reason ? ' Notes: ' + reason : ''}`,
         JSON.stringify({ hotelId: req.params.hotelId }), 'in_app']
      );
    }

    res.json({ message: 'Changes requested' });
  } catch (err) { next(err); }
});

module.exports = router;

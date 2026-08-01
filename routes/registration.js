const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

const parseJson = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === 'object') return val;
  if (Buffer.isBuffer(val)) val = val.toString();
  if (typeof val === 'string') {
    val = val.trim();
    if (!val || val === ' ') return [];
    if (val.startsWith('[') || val.startsWith('{')) { try { return JSON.parse(val); } catch { /* */ } }
    return val.split(/\s+/).filter(Boolean);
  }
  return [];
};

const HOTEL_LIST_FIELDS = 'h.id, h.name, h.slug, h.starRating, h.rating, h.reviewCount, h.city, h.country, h.coverImage, h.startingPrice, h.discount, h.isFeatured, h.amenities, h.status, h.createdAt';

// GET /registration/status - Get owner's hotels and their registration status
router.get('/status', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [hotels] = await pool.query(
      `SELECT id, name, slug, status, city, country, coverImage, logo, rejectionReason, createdAt
       FROM hotels WHERE ownerId = ? ORDER BY createdAt DESC`,
      [req.user.id]
    );
    for (const h of hotels) {
      const [docs] = await pool.query('SELECT id, type, status FROM hotel_documents WHERE hotelId = ?', [h.id]);
      h.documents = docs;
      h.step = computeStep(h, docs);
    }
    res.json({ hotels });
  } catch (err) { next(err); }
});

function computeStep(hotel, docs) {
  if (hotel.status === 'pending_review' || hotel.status === 'active' || hotel.status === 'rejected') return 6;
  if (docs.length < 5) return 4;
  if (!hotel.city || !hotel.country) return 3;
  if (!hotel.description && !hotel.logo) return 2;
  return 2;
}

// POST /registration/step2 - Create or update hotel info
router.post('/step2', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { hotelId, name, logo, coverImage, description, category, hotelType, facilities, services, starRating, phone, email, website } = req.body;
    if (!name) return res.status(400).json({ error: 'Hotel name is required' });

    if (hotelId) {
      const [existing] = await pool.query('SELECT id, ownerId FROM hotels WHERE id = ?', [hotelId]);
      if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });
      if (existing[0].ownerId !== req.user.id) return res.status(403).json({ error: 'Not your hotel' });

      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + hotelId.slice(0, 8);
      await pool.query(
        `UPDATE hotels SET name=?, slug=?, logo=?, coverImage=?, description=?, category=?, hotelType=?,
         facilities=?, services=?, starRating=?, phone=?, email=?, website=? WHERE id=?`,
        [name, slug, logo || null, coverImage || null, description || null, category || 'hotel', hotelType || 'standard',
         JSON.stringify(facilities || []), JSON.stringify(services || []), parseInt(starRating) || 3,
         phone || null, email || null, website || null, hotelId]
      );
      const [hotels] = await pool.query('SELECT * FROM hotels WHERE id = ?', [hotelId]);
      return res.json({ hotel: hotels[0] });
    }

    const id = uuidv4();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + id.slice(0, 8);
    await pool.query(
      `INSERT INTO hotels (id, name, slug, logo, coverImage, description, category, hotelType, facilities, services, starRating, phone, email, website, ownerId, status, isVerified, startingPrice, discount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_verification', FALSE, 0, 0)`,
      [id, name, slug, logo || null, coverImage || null, description || null, category || 'hotel', hotelType || 'standard',
       JSON.stringify(facilities || []), JSON.stringify(services || []), parseInt(starRating) || 3,
       phone || null, email || null, website || null, req.user.id]
    );
    const [hotels] = await pool.query('SELECT * FROM hotels WHERE id = ?', [id]);
    res.status(201).json({ hotel: hotels[0] });
  } catch (err) { next(err); }
});

// PUT /registration/step3/:hotelId - Save location
router.put('/step3/:hotelId', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id, ownerId FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });
    if (existing[0].ownerId !== req.user.id) return res.status(403).json({ error: 'Not your hotel' });

    const { country, province, district, cell, sector, village, googleMapUrl, latitude, longitude, address, city } = req.body;
    if (!country) return res.status(400).json({ error: 'Country is required' });

    await pool.query(
      `UPDATE hotels SET country=?, province=?, district=?, cell=?, sector=?, village=?,
       googleMapUrl=?, latitude=?, longitude=?, address=?, city=? WHERE id=?`,
      [country, province || null, district || null, cell || null, sector || null, village || null,
       googleMapUrl || null, latitude || null, longitude || null, address || null, city || district || null, req.params.hotelId]
    );

    const [hotels] = await pool.query('SELECT * FROM hotels WHERE id = ?', [req.params.hotelId]);
    res.json({ hotel: hotels[0] });
  } catch (err) { next(err); }
});

// POST /registration/step4/:hotelId - Save business verification
router.post('/step4/:hotelId', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id, ownerId FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });
    if (existing[0].ownerId !== req.user.id) return res.status(403).json({ error: 'Not your hotel' });

    const { businessRegNo, hotelLicense, taxNumber, ownerIdCard, companyLogo } = req.body;

    await pool.query(
      `UPDATE hotels SET businessRegNo=?, hotelLicense=?, taxNumber=?, ownerIdCard=?, companyLogo=? WHERE id=?`,
      [businessRegNo || null, hotelLicense || null, taxNumber || null, ownerIdCard || null, companyLogo || null, req.params.hotelId]
    );

    const docTypes = [
      { type: 'business_registration', url: businessRegNo },
      { type: 'hotel_license', url: hotelLicense },
      { type: 'tax_number', url: taxNumber },
      { type: 'owner_id', url: ownerIdCard },
      { type: 'company_logo', url: companyLogo },
    ];

    for (const doc of docTypes) {
      if (doc.url) {
        const [existingDoc] = await pool.query(
          'SELECT id FROM hotel_documents WHERE hotelId = ? AND type = ?',
          [req.params.hotelId, doc.type]
        );
        if (existingDoc.length > 0) {
          await pool.query('UPDATE hotel_documents SET fileUrl = ?, status = ? WHERE id = ?', [doc.url, 'pending', existingDoc[0].id]);
        } else {
          await pool.query(
            'INSERT INTO hotel_documents (id, hotelId, type, fileUrl, status) VALUES (?, ?, ?, ?, ?)',
            [uuidv4(), req.params.hotelId, doc.type, doc.url, 'pending']
          );
        }
      }
    }

    const [docs] = await pool.query('SELECT * FROM hotel_documents WHERE hotelId = ?', [req.params.hotelId]);
    res.json({ documents: docs });
  } catch (err) { next(err); }
});

// POST /registration/step5/:hotelId/rooms - Add room during registration
router.post('/step5/:hotelId/rooms', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id, ownerId FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });
    if (existing[0].ownerId !== req.user.id) return res.status(403).json({ error: 'Not your hotel' });

    const { name, type, price, weekendPrice, holidayPrice, capacity, beds, bathrooms, amenities, images, videoUrl, availability, description, bedType } = req.body;
    if (!name || !type || !price) return res.status(400).json({ error: 'Room name, type, and price are required' });

    const roomId = uuidv4();
    await pool.query(
      `INSERT INTO rooms (id, hotelId, name, type, description, price, weekendPrice, holidayPrice, capacity, bedType, bathrooms, amenities, videoUrl, availability, isAvailable, availableCount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?)`,
      [roomId, req.params.hotelId, name, type, description || null, parseFloat(price),
       weekendPrice ? parseFloat(weekendPrice) : null, holidayPrice ? parseFloat(holidayPrice) : null,
       parseInt(capacity) || 2, bedType || type, parseInt(bathrooms) || 1,
       JSON.stringify(amenities || []), videoUrl || null,
       availability ? JSON.stringify(availability) : null, parseInt(capacity) || 1]
    );

    if (images && Array.isArray(images)) {
      for (const imgUrl of images) {
        if (imgUrl) await pool.query('INSERT INTO room_images (id, roomId, url, alt) VALUES (?, ?, ?, ?)', [uuidv4(), roomId, imgUrl, name]);
      }
    }

    const [priceResult] = await pool.query('SELECT MIN(price) as minPrice FROM rooms WHERE hotelId = ? AND isAvailable = TRUE', [req.params.hotelId]);
    if (priceResult[0].minPrice) {
      await pool.query('UPDATE hotels SET startingPrice = ? WHERE id = ?', [parseFloat(priceResult[0].minPrice), req.params.hotelId]);
    }

    const [rooms] = await pool.query('SELECT * FROM rooms WHERE id = ?', [roomId]);
    res.status(201).json({ room: rooms[0] });
  } catch (err) { next(err); }
});

// GET /registration/step5/:hotelId/rooms - Get rooms during registration
router.get('/step5/:hotelId/rooms', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id, ownerId FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });
    if (existing[0].ownerId !== req.user.id) return res.status(403).json({ error: 'Not your hotel' });

    const [rooms] = await pool.query('SELECT * FROM rooms WHERE hotelId = ?', [req.params.hotelId]);
    for (const room of rooms) {
      const [imgs] = await pool.query('SELECT * FROM room_images WHERE roomId = ?', [room.id]);
      room.images = imgs;
    }
    res.json({ rooms });
  } catch (err) { next(err); }
});

// DELETE /registration/step5/:hotelId/rooms/:roomId
router.delete('/step5/:hotelId/rooms/:roomId', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id, ownerId FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });
    if (existing[0].ownerId !== req.user.id) return res.status(403).json({ error: 'Not your hotel' });

    await pool.query('DELETE FROM room_images WHERE roomId = ?', [req.params.roomId]);
    await pool.query('DELETE FROM rooms WHERE id = ? AND hotelId = ?', [req.params.roomId, req.params.hotelId]);

    const [priceResult] = await pool.query('SELECT MIN(price) as minPrice FROM rooms WHERE hotelId = ? AND isAvailable = TRUE', [req.params.hotelId]);
    await pool.query('UPDATE hotels SET startingPrice = ? WHERE id = ?', [parseFloat(priceResult[0]?.minPrice || 0), req.params.hotelId]);

    res.json({ message: 'Room deleted' });
  } catch (err) { next(err); }
});

// POST /registration/step6/:hotelId/submit - Submit for review
router.post('/step6/:hotelId/submit', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT * FROM hotels WHERE id = ? AND ownerId = ?', [req.params.hotelId, req.user.id]);
    if (existing.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    const hotel = existing[0];
    if (!hotel.name || !hotel.country) {
      return res.status(400).json({ error: 'Please complete hotel info (name, country) before submitting' });
    }

    const [roomCount] = await pool.query('SELECT COUNT(*) as count FROM rooms WHERE hotelId = ?', [req.params.hotelId]);
    if (roomCount[0].count === 0) {
      return res.status(400).json({ error: 'Please add at least one room before submitting' });
    }

    await pool.query('UPDATE hotels SET status = ? WHERE id = ?', ['pending_review', req.params.hotelId]);

    const [admins] = await pool.query('SELECT id FROM users WHERE role = ?', ['admin']);
    for (const admin of admins) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), admin.id, 'hotel_registration', 'New Hotel Registration',
         `Hotel "${hotel.name}" has been submitted for review. Please review the documents and approve or reject.`,
         JSON.stringify({ hotelId: hotel.id }), 'in_app']
      );
    }

    res.json({ message: 'Hotel submitted for review', status: 'pending_review' });
  } catch (err) { next(err); }
});

module.exports = router;

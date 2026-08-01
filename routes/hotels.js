const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, optionalAuth, authorize } = require('../middleware/auth');

const router = express.Router();

// Helper to parse JSON fields from MySQL
const parseJsonField = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === 'object') return val;
  if (Buffer.isBuffer(val)) val = val.toString();
  if (typeof val === 'string') {
    val = val.trim();
    if (!val || val === ' ' || val === 'null') return [];
    if (val.startsWith('[')) {
      try { return JSON.parse(val); } catch { /* fall through */ }
    }
    // space-separated fallback for amenities
    return val.split(/\s+/).filter(Boolean);
  }
  return [];
};

const parseHotel = (hotel) => {
  if (!hotel) return hotel;
  hotel.amenities = parseJsonField(hotel.amenities);
  hotel.nearbyAttractions = parseJsonField(hotel.nearbyAttractions);
  if (hotel.facilities && typeof hotel.facilities === 'string') {
    try { hotel.facilities = JSON.parse(hotel.facilities); } catch { hotel.facilities = []; }
  }
  if (hotel.services && typeof hotel.services === 'string') {
    try { hotel.services = JSON.parse(hotel.services); } catch { hotel.services = []; }
  }
  if (hotel.rating !== undefined && hotel.rating !== null) hotel.rating = parseFloat(hotel.rating) || 0;
  if (hotel.startingPrice !== undefined && hotel.startingPrice !== null) hotel.startingPrice = parseFloat(hotel.startingPrice) || 0;
  if (hotel.starRating !== undefined && hotel.starRating !== null) hotel.starRating = parseInt(hotel.starRating) || 0;
  if (hotel.reviewCount !== undefined && hotel.reviewCount !== null) hotel.reviewCount = parseInt(hotel.reviewCount) || 0;
  if (hotel.discount !== undefined && hotel.discount !== null) hotel.discount = parseFloat(hotel.discount) || 0;
  return hotel;
};

const parseRoom = (room) => {
  if (!room) return room;
  room.amenities = parseJsonField(room.amenities);
  if (room.availability && typeof room.availability === 'string') {
    try { room.availability = JSON.parse(room.availability); } catch { room.availability = null; }
  }
  if (room.price !== undefined && room.price !== null) room.price = parseFloat(room.price) || 0;
  if (room.weekendPrice !== undefined && room.weekendPrice !== null) room.weekendPrice = parseFloat(room.weekendPrice) || 0;
  if (room.holidayPrice !== undefined && room.holidayPrice !== null) room.holidayPrice = parseFloat(room.holidayPrice) || 0;
  if (room.capacity !== undefined && room.capacity !== null) room.capacity = parseInt(room.capacity) || 0;
  if (room.size !== undefined && room.size !== null) room.size = parseFloat(room.size) || 0;
  if (room.discount !== undefined && room.discount !== null) room.discount = parseFloat(room.discount) || 0;
  if (room.taxes !== undefined && room.taxes !== null) room.taxes = parseFloat(room.taxes) || 0;
  if (room.bathrooms !== undefined && room.bathrooms !== null) room.bathrooms = parseInt(room.bathrooms) || 1;
  if (room.availableCount !== undefined && room.availableCount !== null) room.availableCount = parseInt(room.availableCount) || 0;
  if (room.maxGuests !== undefined && room.maxGuests !== null) room.maxGuests = parseInt(room.maxGuests) || 0;
  return room;
};

const HOTEL_LIST_FIELDS = 'h.id, h.name, h.slug, h.starRating, h.rating, h.reviewCount, h.city, h.country, h.coverImage, h.startingPrice, h.discount, h.isFeatured, h.amenities, h.createdAt';

// GET /hotels - List all hotels (lean)
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const { page = 1, limit = 12, sort = 'createdAt' } = req.query;
    const offset = (page - 1) * limit;
    const sortCol = sort === 'rating' ? 'rating' : sort === 'price' ? 'startingPrice' : 'createdAt';
    const safeSort = ['rating', 'startingPrice', 'createdAt'].includes(sortCol) ? sortCol : 'createdAt';

    const [hotels] = await pool.query(
      `SELECT ${HOTEL_LIST_FIELDS} FROM hotels h WHERE h.status = 'active' ORDER BY h.${safeSort} DESC LIMIT ? OFFSET ?`,
      [parseInt(limit), parseInt(offset)]
    );
    const [countResult] = await pool.query("SELECT COUNT(*) as total FROM hotels h WHERE h.status = 'active'");

    res.json({ hotels: hotels.map(parseHotel), total: countResult[0].total, page: parseInt(page), pageSize: parseInt(limit) });
  } catch (err) { next(err); }
});

// GET /hotels/search
router.get('/search', optionalAuth, async (req, res, next) => {
  try {
    const { query, destination, city, country, checkIn, checkOut, minPrice, maxPrice, minRating, starRating, amenities, sortBy, page = 1, limit = 12 } = req.query;
    const offset = (page - 1) * limit;
    let where = ["h.status = 'active'"];
    let params = [];

    if (query) {
      where.push('(h.name LIKE ? OR h.city LIKE ? OR h.country LIKE ? OR h.description LIKE ?)');
      const q = `%${query}%`;
      params.push(q, q, q, q);
    }
    if (destination) { where.push('(h.city LIKE ? OR h.country LIKE ?)'); params.push(`%${destination}%`, `%${destination}%`); }
    if (city) { where.push('h.city = ?'); params.push(city); }
    if (country) { where.push('h.country = ?'); params.push(country); }
    if (minPrice) { where.push('h.startingPrice >= ?'); params.push(parseFloat(minPrice)); }
    if (maxPrice) { where.push('h.startingPrice <= ?'); params.push(parseFloat(maxPrice)); }
    if (minRating) { where.push('h.rating >= ?'); params.push(parseFloat(minRating)); }
    if (starRating) {
      const stars = starRating.split(',').map(Number);
      where.push(`h.starRating IN (${stars.map(() => '?').join(',')})`);
      params.push(...stars);
    }

    let orderBy = 'h.isFeatured DESC, h.rating DESC';
    if (sortBy === 'price_asc') orderBy = 'h.startingPrice ASC';
    else if (sortBy === 'price_desc') orderBy = 'h.startingPrice DESC';
    else if (sortBy === 'rating') orderBy = 'h.rating DESC';
    else if (sortBy === 'reviews') orderBy = 'h.reviewCount DESC';

    const whereClause = where.join(' AND ');
    const [hotels] = await pool.query(
      `SELECT ${HOTEL_LIST_FIELDS} FROM hotels h WHERE ${whereClause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );
    const [countResult] = await pool.query(`SELECT COUNT(*) as total FROM hotels h WHERE ${whereClause}`, params);

    res.json({ hotels: hotels.map(parseHotel), total: countResult[0].total, page: parseInt(page), pageSize: parseInt(limit), filters: req.query });
  } catch (err) { next(err); }
});

// GET /hotels/featured
router.get('/featured', optionalAuth, async (req, res, next) => {
  try {
    const [hotels] = await pool.query(`SELECT ${HOTEL_LIST_FIELDS} FROM hotels h WHERE h.status = 'active' AND h.isFeatured = TRUE ORDER BY h.rating DESC LIMIT 6`);
    res.json({ hotels: hotels.map(parseHotel) });
  } catch (err) { next(err); }
});

// GET /hotels/trending - Most booked hotels
router.get('/trending', optionalAuth, async (req, res, next) => {
  try {
    const [hotels] = await pool.query(
      `SELECT ${HOTEL_LIST_FIELDS}, COALESCE(booking_counts.total, 0) as bookingCount
       FROM hotels h
       LEFT JOIN (
         SELECT hotelId, COUNT(*) as total FROM bookings WHERE status = 'confirmed' GROUP BY hotelId
       ) booking_counts ON h.id = booking_counts.hotelId
       WHERE h.status = 'active'
       ORDER BY bookingCount DESC, h.reviewCount DESC, h.rating DESC
       LIMIT 6`
    );
    res.json({ hotels: hotels.map(parseHotel) });
  } catch (err) { next(err); }
});

// GET /hotels/deals
router.get('/deals', async (req, res, next) => {
  try {
    const [deals] = await pool.query(
      'SELECT d.*, h.name as hotelName, h.coverImage as hotelImage FROM deals d LEFT JOIN hotels h ON d.hotelId = h.id WHERE d.validTo >= NOW() ORDER BY d.discount DESC LIMIT 10'
    );
    res.json({ deals });
  } catch (err) { next(err); }
});

// GET /hotels/nearby
router.get('/nearby', optionalAuth, async (req, res, next) => {
  try {
    const { lat, lng, radius = 50 } = req.query;
    if (!lat || !lng) return res.status(400).json({ error: 'lat and lng are required' });

    const [hotels] = await pool.query(
      `SELECT ${HOTEL_LIST_FIELDS},
        (6371 * acos(cos(radians(?)) * cos(radians(h.latitude)) * cos(radians(h.longitude) - radians(?)) + sin(radians(?)) * sin(radians(h.latitude)))) AS distance
        FROM hotels h
        WHERE h.status = 'active'
        HAVING distance < ? ORDER BY distance LIMIT 10`,
      [parseFloat(lat), parseFloat(lng), parseFloat(lat), parseFloat(radius)]
    );
    res.json({ hotels: hotels.map(parseHotel) });
  } catch (err) { next(err); }
});

// GET /hotels/slug/:slug
router.get('/slug/:slug', optionalAuth, async (req, res, next) => {
  try {
    const [hotels] = await pool.query(
      'SELECT h.*, u.name as ownerName FROM hotels h LEFT JOIN users u ON h.ownerId = u.id WHERE h.slug = ? AND h.status = ?',
      [req.params.slug, 'active']
    );
    if (hotels.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    const hotel = parseHotel(hotels[0]);

    const [images] = await pool.query('SELECT * FROM hotel_images WHERE hotelId = ?', [hotel.id]);
    const [policies] = await pool.query('SELECT * FROM hotel_policies WHERE hotelId = ?', [hotel.id]);
    const [rooms] = await pool.query('SELECT * FROM rooms WHERE hotelId = ? AND isAvailable = TRUE', [hotel.id]);
    const [reviews] = await pool.query('SELECT r.*, u.name as userName, u.avatar as userAvatar FROM reviews r LEFT JOIN users u ON r.userId = u.id WHERE r.hotelId = ? ORDER BY r.createdAt DESC LIMIT 5', [hotel.id]);

    if (rooms.length > 0) {
      const roomIds = rooms.map(r => r.id);
      const placeholders = roomIds.map(() => '?').join(',');
      const [allRoomImgs] = await pool.query(`SELECT * FROM room_images WHERE roomId IN (${placeholders})`, roomIds);
      const imgMap = {};
      for (const img of allRoomImgs) {
        if (!imgMap[img.roomId]) imgMap[img.roomId] = [];
        imgMap[img.roomId].push(img);
      }
      for (const room of rooms) {
        parseRoom(room);
        room.images = imgMap[room.id] || [];
      }
    }

    hotel.images = images;
    hotel.policies = policies;
    hotel.rooms = rooms;
    hotel.reviewsList = reviews;

    if (req.user) {
      const [follow] = await pool.query('SELECT id FROM hotel_follows WHERE userId = ? AND hotelId = ?', [req.user.id, hotel.id]);
      hotel.isFollowing = follow.length > 0;
    }

    res.json({ hotel });
  } catch (err) { next(err); }
});

// GET /hotels/owner/my - Hotels owned by current user
router.get('/owner/my', authenticate, async (req, res, next) => {
  try {
    const [hotels] = await pool.query(
      `SELECT ${HOTEL_LIST_FIELDS} FROM hotels h WHERE h.ownerId = ? ORDER BY h.createdAt DESC`,
      [req.user.id]
    );
    res.json({ hotels: hotels.map(parseHotel) });
  } catch (err) { next(err); }
});

// POST /hotels/owner - Create a new hotel (for hotel owners)
router.post('/owner', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { name, description, shortDescription, starRating, city, country, address, coverImage, phone, email, website, checkInTime, checkOutTime } = req.body;
    if (!name || !city || !country) {
      return res.status(400).json({ error: 'Hotel name, city, and country are required' });
    }

    const id = uuidv4();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + id.slice(0, 8);

    await pool.query(
      `INSERT INTO hotels (id, name, slug, description, shortDescription, starRating, address, city, country, coverImage, phone, email, website, checkInTime, checkOutTime, ownerId, isFeatured, isVerified, startingPrice, discount, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, TRUE, 0, 0, 'pending_verification')`,
      [id, name, slug, description || null, shortDescription || null, parseInt(starRating) || 3, address || null, city, country, coverImage || null, phone || null, email || null, website || null, checkInTime || '14:00', checkOutTime || '11:00', req.user.id]
    );

    const [hotels] = await pool.query('SELECT * FROM hotels WHERE id = ?', [id]);
    res.status(201).json({ hotel: parseHotel(hotels[0]) });
  } catch (err) { next(err); }
});

// PUT /hotels/owner/:id - Update hotel owned by current user
router.put('/owner/:id', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
    if (existing.length === 0) return res.status(403).json({ error: 'Hotel not found or not owned by you' });

    const { name, description, shortDescription, starRating, city, country, address, coverImage, logo, phone, email, website, checkInTime, checkOutTime, amenities, nearbyAttractions, facilities, services, category, hotelType, province, district, cell, sector, village, googleMapUrl, latitude, longitude, cancellationPolicy, businessRegNo, hotelLicense, taxNumber } = req.body;
    const updates = [];
    const values = [];

    if (name) { updates.push('name = ?'); values.push(name); }
    if (description !== undefined) { updates.push('description = ?'); values.push(description); }
    if (shortDescription !== undefined) { updates.push('shortDescription = ?'); values.push(shortDescription); }
    if (starRating) { updates.push('starRating = ?'); values.push(parseInt(starRating)); }
    if (city) { updates.push('city = ?'); values.push(city); }
    if (country) { updates.push('country = ?'); values.push(country); }
    if (address !== undefined) { updates.push('address = ?'); values.push(address); }
    if (coverImage !== undefined) { updates.push('coverImage = ?'); values.push(coverImage); }
    if (phone !== undefined) { updates.push('phone = ?'); values.push(phone); }
    if (email !== undefined) { updates.push('email = ?'); values.push(email); }
    if (website !== undefined) { updates.push('website = ?'); values.push(website); }
    if (checkInTime) { updates.push('checkInTime = ?'); values.push(checkInTime); }
    if (checkOutTime) { updates.push('checkOutTime = ?'); values.push(checkOutTime); }
    if (amenities) { updates.push('amenities = ?'); values.push(Array.isArray(amenities) ? JSON.stringify(amenities) : amenities); }
    if (nearbyAttractions) { updates.push('nearbyAttractions = ?'); values.push(Array.isArray(nearbyAttractions) ? JSON.stringify(nearbyAttractions) : nearbyAttractions); }
    if (logo !== undefined) { updates.push('logo = ?'); values.push(logo); }
    if (facilities !== undefined) { updates.push('facilities = ?'); values.push(Array.isArray(facilities) ? JSON.stringify(facilities) : facilities); }
    if (services !== undefined) { updates.push('services = ?'); values.push(Array.isArray(services) ? JSON.stringify(services) : services); }
    if (category) { updates.push('category = ?'); values.push(category); }
    if (hotelType) { updates.push('hotelType = ?'); values.push(hotelType); }
    if (province !== undefined) { updates.push('province = ?'); values.push(province); }
    if (district !== undefined) { updates.push('district = ?'); values.push(district); }
    if (cell !== undefined) { updates.push('cell = ?'); values.push(cell); }
    if (sector !== undefined) { updates.push('sector = ?'); values.push(sector); }
    if (village !== undefined) { updates.push('village = ?'); values.push(village); }
    if (googleMapUrl !== undefined) { updates.push('googleMapUrl = ?'); values.push(googleMapUrl); }
    if (latitude !== undefined) { updates.push('latitude = ?'); values.push(latitude ? parseFloat(latitude) : null); }
    if (longitude !== undefined) { updates.push('longitude = ?'); values.push(longitude ? parseFloat(longitude) : null); }
    if (cancellationPolicy !== undefined) { updates.push('cancellationPolicy = ?'); values.push(cancellationPolicy); }
    if (businessRegNo !== undefined) { updates.push('businessRegNo = ?'); values.push(businessRegNo); }
    if (hotelLicense !== undefined) { updates.push('hotelLicense = ?'); values.push(hotelLicense); }
    if (taxNumber !== undefined) { updates.push('taxNumber = ?'); values.push(taxNumber); }

    if (updates.length > 0) {
      values.push(req.params.id);
      await pool.query(`UPDATE hotels SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    const [hotels] = await pool.query('SELECT * FROM hotels WHERE id = ?', [req.params.id]);
    res.json({ hotel: parseHotel(hotels[0]) });
  } catch (err) { next(err); }
});

// POST /hotels/owner/rooms - Add a room to owner's hotel
router.post('/owner/rooms', authenticate, async (req, res, next) => {
  try {
    let { hotelId, hotelName, name, type, capacity, bedType, price, size, image, weekendPrice, holidayPrice, bathrooms, videoUrl, amenities, totalQuantity, roomNumber, floor } = req.body;

    // Support looking up hotel by name (typed text) instead of hotelId
    if (!hotelId && hotelName) {
      const [matched] = await pool.query('SELECT id FROM hotels WHERE ownerId = ? AND name = ?', [req.user.id, hotelName]);
      if (matched.length === 0) return res.status(400).json({ error: 'Hotel not found. Please enter the exact hotel name you own.' });
      hotelId = matched[0].id;
    }

    if (!hotelId || !name || !type || !capacity || !bedType || !price || !size) {
      return res.status(400).json({ error: 'All fields are required: hotel name, room name, type, capacity, bedType, price, size' });
    }

    // Verify ownership
    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'You do not own this hotel' });

    const roomId = uuidv4();
    const amenitiesStr = Array.isArray(amenities) ? JSON.stringify(amenities) : (amenities || '');
    await pool.query(
      `INSERT INTO rooms (id, hotelId, name, type, capacity, bedType, price, size, weekendPrice, holidayPrice, bathrooms, videoUrl, amenities, totalQuantity, roomNumber, floor, isAvailable, availableCount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?)`,
      [roomId, hotelId, name, type, parseInt(capacity), bedType, parseFloat(price), parseFloat(size),
       weekendPrice ? parseFloat(weekendPrice) : null,
       holidayPrice ? parseFloat(holidayPrice) : null,
       bathrooms ? parseInt(bathrooms) : 1,
       videoUrl || null,
       amenitiesStr,
       totalQuantity ? parseInt(totalQuantity) : 1,
       roomNumber || null,
       floor ? parseInt(floor) : null,
       totalQuantity ? parseInt(totalQuantity) : 1]
    );

    // Update hotel startingPrice to the lowest room price
    const [priceResult] = await pool.query('SELECT MIN(price) as minPrice FROM rooms WHERE hotelId = ? AND isAvailable = TRUE', [hotelId]);
    if (priceResult[0].minPrice) {
      await pool.query('UPDATE hotels SET startingPrice = ? WHERE id = ?', [parseFloat(priceResult[0].minPrice), hotelId]);
    }

    // Add room image if provided
    if (image) {
      await pool.query('INSERT INTO room_images (id, roomId, url, alt) VALUES (?, ?, ?, ?)', [uuidv4(), roomId, image, name]);
    }

    const [rooms] = await pool.query('SELECT * FROM rooms WHERE id = ?', [roomId]);
    const room = rooms[0];
    parseRoom(room);
    const [imgs] = await pool.query('SELECT * FROM room_images WHERE roomId = ?', [room.id]);
    room.images = imgs;

    res.status(201).json({ room });
  } catch (err) { next(err); }
});

// PUT /hotels/owner/rooms/:id - Update a room
router.put('/owner/rooms/:id', authenticate, async (req, res, next) => {
  try {
    const { name, type, capacity, bedType, price, size, image, isAvailable, weekendPrice, holidayPrice, bathrooms, videoUrl, amenities, totalQuantity, roomNumber, floor } = req.body;

    // Verify ownership through hotel
    const [room] = await pool.query(
      'SELECT r.* FROM rooms r INNER JOIN hotels h ON r.hotelId = h.id WHERE r.id = ? AND h.ownerId = ?',
      [req.params.id, req.user.id]
    );
    if (room.length === 0) return res.status(403).json({ error: 'Room not found or not owned by you' });

    const updates = [];
    const values = [];
    if (name) { updates.push('name = ?'); values.push(name); }
    if (type) { updates.push('type = ?'); values.push(type); }
    if (capacity) { updates.push('capacity = ?'); values.push(parseInt(capacity)); }
    if (bedType) { updates.push('bedType = ?'); values.push(bedType); }
    if (price !== undefined && price !== '') { updates.push('price = ?'); values.push(parseFloat(price)); }
    if (size) { updates.push('size = ?'); values.push(parseFloat(size)); }
    if (isAvailable !== undefined) { updates.push('isAvailable = ?'); values.push(isAvailable); }
    if (weekendPrice !== undefined) { updates.push('weekendPrice = ?'); values.push(weekendPrice ? parseFloat(weekendPrice) : null); }
    if (holidayPrice !== undefined) { updates.push('holidayPrice = ?'); values.push(holidayPrice ? parseFloat(holidayPrice) : null); }
    if (bathrooms !== undefined) { updates.push('bathrooms = ?'); values.push(parseInt(bathrooms) || 1); }
    if (videoUrl !== undefined) { updates.push('videoUrl = ?'); values.push(videoUrl || null); }
    if (amenities !== undefined) { updates.push('amenities = ?'); values.push(Array.isArray(amenities) ? JSON.stringify(amenities) : (amenities || '')); }
    if (totalQuantity !== undefined) { updates.push('totalQuantity = ?'); values.push(parseInt(totalQuantity) || 1); }
    if (roomNumber !== undefined) { updates.push('roomNumber = ?'); values.push(roomNumber || null); }
    if (floor !== undefined) { updates.push('floor = ?'); values.push(parseInt(floor) || null); }

    if (updates.length > 0) {
      values.push(req.params.id);
      await pool.query(`UPDATE rooms SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    // Update hotel startingPrice to the lowest room price
    const hotelId = room[0].hotelId;
    const [priceResult] = await pool.query('SELECT MIN(price) as minPrice FROM rooms WHERE hotelId = ? AND isAvailable = TRUE', [hotelId]);
    if (priceResult[0].minPrice) {
      await pool.query('UPDATE hotels SET startingPrice = ? WHERE id = ?', [parseFloat(priceResult[0].minPrice), hotelId]);
    }

    if (image) {
      const [existing] = await pool.query('SELECT id FROM room_images WHERE roomId = ? LIMIT 1', [req.params.id]);
      if (existing.length > 0) {
        await pool.query('UPDATE room_images SET url = ? WHERE id = ?', [image, existing[0].id]);
      } else {
        await pool.query('INSERT INTO room_images (id, roomId, url, alt) VALUES (?, ?, ?, ?)', [uuidv4(), req.params.id, image, name || 'Room']);
      }
    }

    const [rooms] = await pool.query('SELECT * FROM rooms WHERE id = ?', [req.params.id]);
    const updated = rooms[0];
    parseRoom(updated);
    const [imgs] = await pool.query('SELECT * FROM room_images WHERE roomId = ?', [updated.id]);
    updated.images = imgs;

    res.json({ room: updated });
  } catch (err) { next(err); }
});

// DELETE /hotels/owner/rooms/:id - Delete a room
router.delete('/owner/rooms/:id', authenticate, async (req, res, next) => {
  try {
    const [room] = await pool.query(
      'SELECT r.* FROM rooms r INNER JOIN hotels h ON r.hotelId = h.id WHERE r.id = ? AND h.ownerId = ?',
      [req.params.id, req.user.id]
    );
    if (room.length === 0) return res.status(403).json({ error: 'Room not found or not owned by you' });

    const hotelId = room[0].hotelId;
    await pool.query('DELETE FROM room_images WHERE roomId = ?', [req.params.id]);
    await pool.query('DELETE FROM rooms WHERE id = ?', [req.params.id]);

    // Update hotel startingPrice to the lowest remaining room price
    const [priceResult] = await pool.query('SELECT MIN(price) as minPrice FROM rooms WHERE hotelId = ? AND isAvailable = TRUE', [hotelId]);
    await pool.query('UPDATE hotels SET startingPrice = ? WHERE id = ?', [parseFloat(priceResult[0]?.minPrice || 0), hotelId]);

    res.json({ message: 'Room deleted' });
  } catch (err) { next(err); }
});

// GET /hotels/new - Recently approved hotels
router.get('/new', optionalAuth, async (req, res, next) => {
  try {
    const { limit = 6 } = req.query;
    const [hotels] = await pool.query(
      `SELECT ${HOTEL_LIST_FIELDS} FROM hotels h WHERE h.status = 'active' ORDER BY h.updatedAt DESC LIMIT ?`,
      [parseInt(limit)]
    );
    res.json({ hotels: hotels.map(parseHotel) });
  } catch (err) { next(err); }
});

// GET /hotels/my-favorites - Current user's favorite hotels (must be before /:id)
router.get('/my-favorites', authenticate, async (req, res, next) => {
  try {
    const { limit = 50 } = req.query;
    const [hotels] = await pool.query(
      `SELECT h.id, h.name, h.slug, h.starRating, h.rating, h.reviewCount, h.city, h.country,
              h.coverImage, h.startingPrice, h.discount, h.amenities, hf.createdAt as favoritedAt
       FROM hotel_follows hf
       INNER JOIN hotels h ON hf.hotelId = h.id
       WHERE hf.userId = ?
       ORDER BY hf.createdAt DESC
       LIMIT ?`,
      [req.user.id, parseInt(limit)]
    );
    res.json({ favorites: hotels.map(parseHotel) });
  } catch (err) { next(err); }
});

// GET /hotels/:id
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const param = req.params.id;
    const [hotels] = await pool.query(
      'SELECT h.*, u.name as ownerName FROM hotels h LEFT JOIN users u ON h.ownerId = u.id WHERE (h.id = ? OR h.slug = ?) AND h.status = ?',
      [param, param, 'active']
    );
    if (hotels.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    const hotel = parseHotel(hotels[0]);
    const [images] = await pool.query('SELECT * FROM hotel_images WHERE hotelId = ?', [hotel.id]);
    const [policies] = await pool.query('SELECT * FROM hotel_policies WHERE hotelId = ?', [hotel.id]);
    const [rooms] = await pool.query('SELECT * FROM rooms WHERE hotelId = ?', [hotel.id]);
    const [reviews] = await pool.query('SELECT r.*, u.name as userName, u.avatar as userAvatar FROM reviews r LEFT JOIN users u ON r.userId = u.id WHERE r.hotelId = ? ORDER BY r.createdAt DESC', [hotel.id]);
    const [services] = await pool.query('SELECT * FROM hotel_services WHERE hotelId = ? AND isAvailable = TRUE', [hotel.id]);

    if (rooms.length > 0) {
      const roomIds = rooms.map(r => r.id);
      const placeholders = roomIds.map(() => '?').join(',');

      // Batch load room images
      const [allRoomImgs] = await pool.query(`SELECT * FROM room_images WHERE roomId IN (${placeholders})`, roomIds);
      const imgMap = {};
      for (const img of allRoomImgs) {
        if (!imgMap[img.roomId]) imgMap[img.roomId] = [];
        imgMap[img.roomId].push(img);
      }

      // Batch load room inventory counts
      const [allInvCounts] = await pool.query(
        `SELECT roomId, COUNT(CASE WHEN status = 'available' THEN 1 END) as available, COUNT(*) as total FROM room_inventory WHERE roomId IN (${placeholders}) GROUP BY roomId`,
        roomIds
      );
      const invMap = {};
      for (const row of allInvCounts) invMap[row.roomId] = row;

      // Batch load booked dates
      const [allBookedDates] = await pool.query(
        `SELECT roomId, DATE_FORMAT(inventoryDate, '%Y-%m-%d') as inventoryDate FROM room_date_inventory WHERE roomId IN (${placeholders}) AND status = 'booked' AND inventoryDate >= CURDATE() ORDER BY inventoryDate LIMIT 30`,
        roomIds
      );
      const bookedMap = {};
      for (const row of allBookedDates) {
        if (!bookedMap[row.roomId]) bookedMap[row.roomId] = [];
        bookedMap[row.roomId].push(row.inventoryDate);
      }

      for (const room of rooms) {
        parseRoom(room);
        room.images = imgMap[room.id] || [];
        const inv = invMap[room.id];
        if (inv && inv.total > 0) {
          room.availableCount = inv.available || 0;
          room.totalQuantity = inv.total || 0;
        }
        room.bookedDates = bookedMap[room.id] || [];
      }
    }

    hotel.images = images;
    hotel.policies = policies;
    hotel.rooms = rooms;
    hotel.reviewsList = reviews;
    hotel.services = services;

    if (req.user) {
      try {
        const [follow] = await pool.query('SELECT id FROM hotel_follows WHERE userId = ? AND hotelId = ?', [req.user.id, hotel.id]);
        hotel.isFollowing = follow.length > 0;
      } catch { hotel.isFollowing = false; }
      try {
        const [like] = await pool.query('SELECT id FROM hotel_likes WHERE userId = ? AND hotelId = ?', [req.user.id, hotel.id]);
        hotel.isLiked = like.length > 0;
      } catch { hotel.isLiked = false; }
    }

    res.json({ hotel });
  } catch (err) { next(err); }
});

// GET /hotels/:id/reviews
router.get('/:id/reviews', async (req, res, next) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const offset = (page - 1) * limit;
    const [reviews] = await pool.query(
      'SELECT r.*, u.name as userName, u.avatar as userAvatar FROM reviews r LEFT JOIN users u ON r.userId = u.id WHERE r.hotelId = ? ORDER BY r.createdAt DESC LIMIT ? OFFSET ?',
      [req.params.id, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query('SELECT COUNT(*) as total FROM reviews WHERE hotelId = ?', [req.params.id]);
    res.json({ reviews, total: count[0].total });
  } catch (err) { next(err); }
});

// GET /hotels/:id/rooms
router.get('/:id/rooms', async (req, res, next) => {
  try {
    const [rooms] = await pool.query('SELECT * FROM rooms WHERE hotelId = ?', [req.params.id]);
    if (rooms.length > 0) {
      const roomIds = rooms.map(r => r.id);
      const placeholders = roomIds.map(() => '?').join(',');
      const [allImgs] = await pool.query(`SELECT * FROM room_images WHERE roomId IN (${placeholders})`, roomIds);
      const imgMap = {};
      for (const img of allImgs) {
        if (!imgMap[img.roomId]) imgMap[img.roomId] = [];
        imgMap[img.roomId].push(img);
      }
      for (const room of rooms) {
        parseRoom(room);
        room.images = imgMap[room.id] || [];
      }
    }
    res.json({ rooms });
  } catch (err) { next(err); }
});

// GET /hotels/:id/availability
router.get('/:id/availability', async (req, res, next) => {
  try {
    const { checkIn, checkOut, guests } = req.query;
    const [rooms] = await pool.query(
      'SELECT r.* FROM rooms r WHERE r.hotelId = ? AND r.isAvailable = TRUE AND r.availableCount > 0',
      [req.params.id]
    );

    if (rooms.length > 0) {
      const roomIds = rooms.map(r => r.id);
      const placeholders = roomIds.map(() => '?').join(',');
      const [allImgs] = await pool.query(`SELECT * FROM room_images WHERE roomId IN (${placeholders})`, roomIds);
      const imgMap = {};
      for (const img of allImgs) {
        if (!imgMap[img.roomId]) imgMap[img.roomId] = [];
        imgMap[img.roomId].push(img);
      }
      for (const room of rooms) {
        parseRoom(room);
        room.images = imgMap[room.id] || [];
      }
    }

    res.json({ rooms, available: rooms.length > 0 });
  } catch (err) { next(err); }
});

// POST /hotels/:id/follow
router.post('/:id/follow', authenticate, async (req, res, next) => {
  try {
    const existing = await pool.query('SELECT id FROM hotel_follows WHERE userId = ? AND hotelId = ?', [req.user.id, req.params.id]);
    if (existing[0].length > 0) return res.status(400).json({ error: 'Already following' });

    await pool.query('INSERT INTO hotel_follows (id, userId, hotelId) VALUES (?, ?, ?)', [uuidv4(), req.user.id, req.params.id]);
    await pool.query('UPDATE hotels SET followersCount = followersCount + 1 WHERE id = ?', [req.params.id]);
    res.json({ message: 'Following hotel' });
  } catch (err) { next(err); }
});

// DELETE /hotels/:id/follow
router.delete('/:id/follow', authenticate, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM hotel_follows WHERE userId = ? AND hotelId = ?', [req.user.id, req.params.id]);
    await pool.query('UPDATE hotels SET followersCount = GREATEST(0, followersCount - 1) WHERE id = ?', [req.params.id]);
    res.json({ message: 'Unfollowed hotel' });
  } catch (err) { next(err); }
});

// POST /hotels/:id/like
router.post('/:id/like', authenticate, async (req, res, next) => {
  try {
    const existing = await pool.query('SELECT id FROM hotel_likes WHERE userId = ? AND hotelId = ?', [req.user.id, req.params.id]);
    if (existing[0].length > 0) return res.status(400).json({ error: 'Already liked' });

    await pool.query('INSERT INTO hotel_likes (id, userId, hotelId) VALUES (?, ?, ?)', [uuidv4(), req.user.id, req.params.id]);
    await pool.query('UPDATE hotels SET likesCount = likesCount + 1 WHERE id = ?', [req.params.id]);
    const [count] = await pool.query('SELECT likesCount FROM hotels WHERE id = ?', [req.params.id]);
    res.json({ message: 'Liked hotel', likesCount: count[0]?.likesCount || 0 });
  } catch (err) { next(err); }
});

// DELETE /hotels/:id/like
router.delete('/:id/like', authenticate, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM hotel_likes WHERE userId = ? AND hotelId = ?', [req.user.id, req.params.id]);
    await pool.query('UPDATE hotels SET likesCount = GREATEST(0, likesCount - 1) WHERE id = ?', [req.params.id]);
    const [count] = await pool.query('SELECT likesCount FROM hotels WHERE id = ?', [req.params.id]);
    res.json({ message: 'Unliked hotel', likesCount: count[0]?.likesCount || 0 });
  } catch (err) { next(err); }
});

// GET /hotels/:id/similar
router.get('/:id/similar', async (req, res, next) => {
  try {
    const [hotel] = await pool.query('SELECT city, country FROM hotels WHERE id = ?', [req.params.id]);
    if (hotel.length === 0) return res.json({ hotels: [] });

    const [hotels] = await pool.query(
      'SELECT h.*, u.name as ownerName FROM hotels h LEFT JOIN users u ON h.ownerId = u.id WHERE h.id != ? AND h.status = ? AND (h.city = ? OR h.country = ?) ORDER BY h.rating DESC LIMIT 4',
      [req.params.id, 'active', hotel[0].city, hotel[0].country]
    );
    res.json({ hotels: hotels.map(parseHotel) });
  } catch (err) { next(err); }
});

// GET /hotels/:id/virtual-tour
router.get('/:id/virtual-tour', async (req, res, next) => {
  try {
    const [hotels] = await pool.query('SELECT virtualTourUrl, videoUrl FROM hotels WHERE id = ?', [req.params.id]);
    if (hotels.length === 0) return res.status(404).json({ error: 'Hotel not found' });
    res.json({ virtualTourUrl: hotels[0].virtualTourUrl, videoUrl: hotels[0].videoUrl });
  } catch (err) { next(err); }
});

module.exports = router;

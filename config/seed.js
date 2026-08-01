const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const pool = require('./database');

async function seed() {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    // Check if data already exists
    const [existing] = await conn.query('SELECT COUNT(*) as count FROM users');
    if (existing[0].count > 0) {
      console.log('Database already seeded.');
      await conn.commit();
      return;
    }

    const hash = await bcrypt.hash('Password123!', 10);

    // Users
    const adminId = uuidv4();
    const ownerId = uuidv4();
    const ownerId2 = uuidv4();
    const userId = uuidv4();
    const userId2 = uuidv4();

    const users = [
      [adminId, 'admin@booknova.com', hash, 'Admin User', '+250788100001', null, 'admin', true],
      [ownerId, 'owner@booknova.com', hash, 'Hotel Owner', '+250788100002', null, 'hotel_owner', true],
      [ownerId2, 'owner2@booknova.com', hash, 'Jane Hotels', '+250788100003', null, 'hotel_owner', true],
      [userId, 'user@booknova.com', hash, 'John Traveler', '+250788100004', null, 'user', true],
      [userId2, 'user2@booknova.com', hash, 'Sarah Guest', '+250788100005', null, 'user', true],
    ];

    for (const u of users) {
      await conn.query('INSERT INTO users (id, email, password, name, phone, avatar, role, isVerified) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', u);
    }

    // Wallets
    for (const uid of [userId, userId2]) {
      await conn.query('INSERT INTO wallets (id, userId, balance, currency) VALUES (?, ?, ?, ?)', [uuidv4(), uid, 500.00, 'USD']);
    }

    // Destinations
    const destinations = [
      [uuidv4(), 'Kigali', 'Rwanda', 'https://images.unsplash.com/photo-1580060839134-75a5edca2e99?w=600&h=400&fit=crop', 156, 'The cleanest city in Africa with vibrant culture and stunning hills.'],
      [uuidv4(), 'Zanzibar', 'Tanzania', 'https://images.unsplash.com/photo-1590523741831-ab7e8b8f9c7f?w=600&h=400&fit=crop', 203, 'A tropical paradise with pristine beaches and rich history.'],
      [uuidv4(), 'Nairobi', 'Kenya', 'https://images.unsplash.com/photo-1611348524140-53c9a25263d6?w=600&h=400&fit=crop', 178, 'The safari capital of the world with amazing wildlife.'],
      [uuidv4(), 'Cape Town', 'South Africa', 'https://images.unsplash.com/photo-1580060839134-75a5edca2e99?w=600&h=400&fit=crop', 312, 'Where mountains meet the ocean in breathtaking beauty.'],
      [uuidv4(), 'Marrakech', 'Morocco', 'https://images.unsplash.com/photo-1518730518541-d0843268c287?w=600&h=400&fit=crop', 245, 'A feast for the senses with bustling souks and palaces.'],
      [uuidv4(), 'Cairo', 'Egypt', 'https://images.unsplash.com/photo-1572252009286-268acec5ca0a?w=600&h=400&fit=crop', 189, 'Home to the great pyramids and ancient wonders.'],
      [uuidv4(), 'Accra', 'Ghana', 'https://images.unsplash.com/photo-1609766934003-2efa4ac75c4c?w=600&h=400&fit=crop', 134, 'Warm hospitality and vibrant nightlife in West Africa.'],
      [uuidv4(), 'Addis Ababa', 'Ethiopia', 'https://images.unsplash.com/photo-1523805009345-7448845a9e53?w=600&h=400&fit=crop', 98, 'A city of contrast with rich coffee culture.'],
    ];

    for (const d of destinations) {
      await conn.query('INSERT INTO destinations (id, name, country, image, hotelCount, description) VALUES (?, ?, ?, ?, ?, ?)', d);
    }

    // Hotels
    const hotelIds = [];
    const hotelData = [
      {
        id: uuidv4(), name: 'Kigali Serena Hotel', slug: 'kigali-serena-hotel',
        desc: 'A luxury 5-star hotel in the heart of Kigali offering world-class amenities, breathtaking views, and exceptional service.',
        shortDesc: 'Luxury 5-star hotel in central Kigali with stunning hill views',
        stars: 5, rating: 4.8, reviews: 234, address: '1 Kenyatta Avenue', city: 'Kigali', country: 'Rwanda',
        lat: -1.9403, lng: 29.8739, featured: true, verified: true, price: 250.00,
        cover: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=800&h=500&fit=crop',
        owner: ownerId,
        amenities: ['wifi','pool','spa','restaurant','gym','bar','ac','room_service','parking'],
        phone: '+250788300001', email: 'info@kigaliserena.com',
        checkIn: '14:00', checkOut: '11:00',
        nearby: [{ name: 'Kigali Convention Centre', type: 'landmark', distance: '0.5 km' }, { name: 'Kigali Genocide Memorial', type: 'museum', distance: '2 km' }],
      },
      {
        id: uuidv4(), name: 'Radisson Blu Kigali', slug: 'radisson-blu-kigali',
        desc: 'Modern luxury meets Rwandan hospitality at this elegant hotel with panoramic city views and world-class dining.',
        shortDesc: 'Elegant modern hotel with panoramic city views',
        stars: 5, rating: 4.6, reviews: 189, address: '2 KN 5 Ave', city: 'Kigali', country: 'Rwanda',
        lat: -1.9536, lng: 29.8822, featured: true, verified: true, price: 200.00,
        cover: 'https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?w=800&h=500&fit=crop',
        owner: ownerId,
        amenities: ['wifi','pool','restaurant','gym','spa','bar','parking','breakfast','ac'],
        phone: '+250788300002', email: 'info@radissonblukigali.com',
        checkIn: '15:00', checkOut: '12:00',
        nearby: [{ name: 'Kigali Tower', type: 'business', distance: '0.3 km' }, { name: 'Nyabugogo Market', type: 'market', distance: '1.5 km' }],
      },
      {
        id: uuidv4(), name: 'Zuri Zanzibar Hotel', slug: 'zuri-zanzibar-hotel',
        desc: 'Beachfront paradise on the pristine shores of Zanzibar with traditional Swahili architecture and modern luxury.',
        shortDesc: 'Beachfront paradise with Swahili architecture',
        stars: 5, rating: 4.9, reviews: 312, address: 'Kendwa Beach', city: 'Zanzibar', country: 'Tanzania',
        lat: -6.0221, lng: 39.2869, featured: true, verified: true, price: 350.00,
        cover: 'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?w=800&h=500&fit=crop',
        owner: ownerId2,
        amenities: ['wifi','pool','spa','restaurant','beach','bar','breakfast','ac','shuttle','pet'],
        phone: '+255777300003', email: 'info@zeczanzibar.com',
        checkIn: '14:00', checkOut: '11:00',
        nearby: [{ name: 'Kendwa Beach', type: 'beach', distance: '0.1 km' }, { name: 'Stone Town', type: 'heritage', distance: '5 km' }],
      },
      {
        id: uuidv4(), name: 'Nairobi Safari Park Hotel', slug: 'nairobi-safari-park-hotel',
        desc: 'Experience the wild side of luxury at this unique hotel surrounded by Nairobi National Park.',
        shortDesc: 'Luxury hotel adjacent to Nairobi National Park',
        stars: 5, rating: 4.7, reviews: 278, address: 'Karen Road', city: 'Nairobi', country: 'Kenya',
        lat: -1.3192, lng: 36.6903, featured: true, verified: true, price: 280.00,
        cover: 'https://images.unsplash.com/photo-1564501049412-61c2a3083791?w=800&h=500&fit=crop',
        owner: ownerId,
        amenities: ['wifi','pool','spa','restaurant','gym','parking','breakfast','ac','family'],
        phone: '+254202000004', email: 'info@safariparkhotel.com',
        checkIn: '14:00', checkOut: '10:00',
        nearby: [{ name: 'Nairobi National Park', type: 'wildlife', distance: '0.5 km' }, { name: 'Giraffe Centre', type: 'attraction', distance: '2 km' }],
      },
      {
        id: uuidv4(), name: 'The Silo Hotel Cape Town', slug: 'the-silo-hotel-cape-town',
        desc: 'A jewel of art deco luxury perched above the Zeitz Museum of Contemporary Art Africa with Table Mountain views.',
        shortDesc: 'Art deco luxury above Zeitz MOCAA',
        stars: 5, rating: 4.9, reviews: 456, address: 'Victoria & Alfred Waterfront', city: 'Cape Town', country: 'South Africa',
        lat: -33.9285, lng: 18.4218, featured: true, verified: true, price: 450.00,
        cover: 'https://images.unsplash.com/photo-1582719508461-905c673771fd?w=800&h=500&fit=crop',
        owner: ownerId2,
        amenities: ['wifi','spa','restaurant','bar','room_service','ac','desk','minibar','safe'],
        phone: '+27210000005', email: 'info@thesilohotel.com',
        checkIn: '14:00', checkOut: '11:00',
        nearby: [{ name: 'Table Mountain', type: 'nature', distance: '3 km' }, { name: 'Zeitz MOCAA', type: 'museum', distance: '0.1 km' }],
      },
      {
        id: uuidv4(), name: 'Marrakech Riad Palace', slug: 'marrakech-riad-palace',
        desc: 'Step into a world of intricate mosaics, fragrant courtyards, and rooftop terraces in the ancient medina.',
        shortDesc: 'Traditional Riad luxury in the heart of the medina',
        stars: 4, rating: 4.5, reviews: 198, address: 'Derb El Hammam, Medina', city: 'Marrakech', country: 'Morocco',
        lat: 31.6258, lng: -7.9891, featured: false, verified: true, price: 180.00,
        cover: 'https://images.unsplash.com/photo-1539037116277-4db20889f2d4?w=800&h=500&fit=crop',
        owner: ownerId,
        amenities: ['wifi','spa','restaurant','breakfast','ac','balcony','laundry'],
        phone: '+212524000006', email: 'info@riadpalace.com',
        checkIn: '13:00', checkOut: '11:00',
        nearby: [{ name: 'Jemaa el-Fnaa', type: 'market', distance: '0.3 km' }, { name: 'Bahia Palace', type: 'heritage', distance: '0.5 km' }],
      },
    ];

    for (const h of hotelData) {
      hotelIds.push(h.id);
      await conn.query(
        `INSERT INTO hotels (id, name, slug, description, shortDescription, starRating, rating, reviewCount, address, city, country, latitude, longitude, coverImage, ownerId, isFeatured, isVerified, startingPrice, amenities, nearbyAttractions, phone, email, checkInTime, checkOutTime) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [h.id, h.name, h.slug, h.desc, h.shortDesc, h.stars, h.rating, h.reviews, h.address, h.city, h.country, h.lat, h.lng, h.cover, h.owner, h.featured, h.verified, h.price, JSON.stringify(h.amenities), JSON.stringify(h.nearby), h.phone, h.email, h.checkIn, h.checkOut]
      );
    }

    // Hotel Images
    const imgTypes = ['exterior', 'interior', 'room', 'amenity', 'dining'];
    for (const hid of hotelIds) {
      for (let i = 0; i < 3; i++) {
        await conn.query('INSERT INTO hotel_images (id, hotelId, url, alt, type) VALUES (?, ?, ?, ?, ?)', [
          uuidv4(), hid,
          `https://images.unsplash.com/photo-1566073771259-6a8506099945?w=800&h=600&fit=crop`,
          `${hotelData.find(h => h.id === hid)?.name} image ${i + 1}`,
          imgTypes[i]
        ]);
      }
    }

    // Hotel Policies
    for (const hid of hotelIds) {
      const policies = [
        [uuidv4(), hid, 'Free Cancellation', 'Free cancellation up to 48 hours before check-in.', 'cancellation'],
        [uuidv4(), hid, 'Check-in Time', 'Check-in is available from 2:00 PM.', 'check_in'],
        [uuidv4(), hid, 'Check-out Time', 'Please check out by 11:00 AM.', 'check_out'],
        [uuidv4(), hid, 'Payment', 'We accept all major credit cards and mobile money.', 'payment'],
      ];
      for (const p of policies) {
        await conn.query('INSERT INTO hotel_policies (id, hotelId, title, description, category) VALUES (?, ?, ?, ?, ?)', p);
      }
    }

    // Rooms
    const roomTypes = [
      { name: 'Standard Room', type: 'standard', size: 25, capacity: 2, bed: 'Queen Bed', bath: 'Shower', price: 0.8, guests: 2, floor: 1, view: 'City View' },
      { name: 'Deluxe Room', type: 'deluxe', size: 35, capacity: 2, bed: 'King Bed', bath: 'Bathtub & Shower', price: 1.0, guests: 2, floor: 3, view: 'Pool View' },
      { name: 'Executive Suite', type: 'suite', size: 55, capacity: 3, bed: 'King Bed', bath: 'Jacuzzi', price: 1.6, guests: 3, floor: 5, view: 'Mountain View' },
      { name: 'Presidential Suite', type: 'presidential', size: 85, capacity: 4, bed: 'King Bed + Sofa', bath: 'Luxury Spa Bath', price: 2.5, guests: 4, floor: 7, view: 'Panoramic View' },
    ];

    const roomIds = [];
    for (const hid of hotelIds) {
      const hotel = hotelData.find(h => h.id === hid);
      for (const rt of roomTypes) {
        const rid = uuidv4();
        roomIds.push(rid);
        const roomPrice = hotel.price * rt.price;
        const amenities = ['wifi', 'ac', 'tv', 'minibar', 'safe', 'coffee'];
        await conn.query(
          'INSERT INTO rooms (id, hotelId, name, description, type, size, capacity, bedType, bathroom, price, taxes, amenities, isAvailable, availableCount, maxGuests, floor, view) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, hid, rt.name, `${rt.name} with ${rt.bed} and ${rt.view}`, rt.type, rt.size, rt.capacity, rt.bed, rt.bath, roomPrice, roomPrice * 0.1, JSON.stringify(amenities), true, Math.floor(Math.random() * 5) + 1, rt.guests, rt.floor, rt.view]
        );
        await conn.query('INSERT INTO room_images (id, roomId, url, alt, type) VALUES (?, ?, ?, ?, ?)', [
          uuidv4(), rid, 'https://images.unsplash.com/photo-1631049307264-da0ec9d70304?w=800&h=600&fit=crop', rt.name, 'room'
        ]);
      }
    }

    // Reviews
    const reviewTexts = [
      { title: 'Amazing experience!', comment: 'Absolutely loved my stay. The service was impeccable and the views were breathtaking.', pros: 'Great location, friendly staff', cons: 'Could improve breakfast variety', rating: 5 },
      { title: 'Great hotel, minor issues', comment: 'Overall a wonderful stay. Room was spacious and clean.', pros: 'Beautiful rooms, great pool', cons: 'WiFi was slow at times', rating: 4 },
      { title: 'Good value for money', comment: 'Nice hotel with good amenities. Would recommend for business travelers.', pros: 'Good location, professional staff', cons: 'Parking could be better', rating: 4 },
      { title: 'Perfect getaway', comment: 'We had the most wonderful honeymoon here. Everything was perfect.', pros: 'Romantic atmosphere, amazing spa', cons: 'None really', rating: 5 },
      { title: 'Decent stay', comment: 'It was okay. Nothing special but met expectations.', pros: 'Clean rooms', cons: 'Noisy at night, slow service', rating: 3 },
    ];

    for (const hid of hotelIds) {
      for (let i = 0; i < 3; i++) {
        const rev = reviewTexts[i];
        await conn.query(
          'INSERT INTO reviews (id, userId, hotelId, rating, title, comment, pros, cons, isVerified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [uuidv4(), [userId, userId2][i % 2], hid, rev.rating, rev.title, rev.comment, rev.pros, rev.cons, true]
        );
      }
    }

    // Deals
    const dealData = [
      [uuidv4(), 'Early Bird Special', 'Book 30 days in advance and save big!', 25, hotelIds[0], '2026-01-01', '2026-12-31', 'EARLY25', 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=400&h=300&fit=crop'],
      [uuidv4(), 'Weekend Getaway', 'Escape for the weekend with exclusive rates', 15, hotelIds[1], '2026-01-01', '2026-12-31', 'WEEKEND15', 'https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?w=400&h=300&fit=crop'],
      [uuidv4(), 'Honeymoon Package', 'Romantic getaway with complimentary spa', 20, hotelIds[2], '2026-01-01', '2026-12-31', 'LOVE20', 'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?w=400&h=300&fit=crop'],
      [uuidv4(), 'Summer Safari Deal', 'Experience the wild at unbeatable prices', 30, hotelIds[3], '2026-06-01', '2026-09-30', 'SAFARI30', 'https://images.unsplash.com/photo-1564501049412-61c2a3083791?w=400&h=300&fit=crop'],
    ];

    for (const d of dealData) {
      await conn.query('INSERT INTO deals (id, title, description, discount, hotelId, validFrom, validTo, code, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', d);
    }

    // Sample bookings
    const bookingNumber = 'BN' + Date.now().toString(36).toUpperCase();
    await conn.query(
      `INSERT INTO bookings (id, bookingNumber, userId, hotelId, roomId, checkIn, checkOut, guests, nights, totalPrice, taxes, status, paymentStatus, paymentMethod) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [uuidv4(), bookingNumber, userId, hotelIds[0], roomIds[0], '2026-08-01', '2026-08-03', JSON.stringify({ adults: 2, children: 0, rooms: 1, firstName: 'John', lastName: 'Traveler', email: 'user@booknova.com', phone: '+250788100004' }), 2, 500.00, 50.00, 'confirmed', 'paid', 'mtn_momo']
    );

    // Sample notifications
    await conn.query('INSERT INTO notifications (id, userId, type, title, message, isRead) VALUES (?, ?, ?, ?, ?, ?)', [uuidv4(), userId, 'booking', 'Booking Confirmed', 'Your booking at Kigali Serena Hotel has been confirmed!', false]);
    await conn.query('INSERT INTO notifications (id, userId, type, title, message, isRead) VALUES (?, ?, ?, ?, ?, ?)', [uuidv4(), userId, 'promotion', 'Special Offer', 'Get 25% off your next booking with code EARLY25', false]);

    // Activity feed
    for (const hid of hotelIds.slice(0, 3)) {
      await conn.query(
        'INSERT INTO activity_feed (id, type, businessId, title, content, image, likesCount, commentsCount, sharesCount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), 'promotion', ownerId, 'New Package Available!', 'Check out our exclusive weekend packages with amazing discounts.', 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=600&h=400&fit=crop', Math.floor(Math.random() * 100), Math.floor(Math.random() * 20), Math.floor(Math.random() * 15)]
      );
    }

    await conn.commit();
    console.log('Seed data inserted successfully!');
  } catch (err) {
    await conn.rollback();
    console.error('Seed failed:', err);
    throw err;
  } finally {
    conn.release();
    await pool.end();
  }
}

seed().catch(() => process.exit(1));

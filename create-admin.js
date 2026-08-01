const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const pool = require('./config/database');

async function createAdmin() {
  try {
    const email = 'uwiringiyimanamoise911@gmail.com';
    const password = 'moise300';
    const name = 'Admin Moise';
    
    // Check if user exists
    const [existing] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    const hash = await bcrypt.hash(password, 12);
    
    if (existing.length > 0) {
      // Update
      await pool.query('UPDATE users SET password = ?, role = "admin" WHERE email = ?', [hash, email]);
      console.log('Admin user updated successfully.');
    } else {
      // Insert
      const id = uuidv4();
      await pool.query(
        'INSERT INTO users (id, email, password, name, role, isVerified) VALUES (?, ?, ?, ?, "admin", true)',
        [id, email, hash, name]
      );
      console.log('Admin user created successfully.');
    }
  } catch (err) {
    console.error('Error:', err);
  } finally {
    process.exit(0);
  }
}

createAdmin();

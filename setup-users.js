const bcrypt = require('bcrypt');
const db = require('./db');

const saltRounds = 10;

async function setupUsers() {
  const connection = await db.promise();

  const users = [
    { username: 'owner', password: 'Shooter123@', role: 'owner' },
    { username: 'staff', password: 'Admin123@', role: 'staff' }
  ];

  console.log('Setting up users...');

  for (const user of users) {
    try {
      // Check if user already exists
      const [existing] = await connection.query('SELECT * FROM users WHERE username = ?', [user.username]);
      
      if (existing.length === 0) {
        const passwordHash = await bcrypt.hash(user.password, saltRounds);
        await connection.query(
          'INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)',
          [user.username, passwordHash, user.role]
        );
        console.log(`User '${user.username}' created.`);
      } else {
        console.log(`User '${user.username}' already exists.`);
      }
    } catch (error) {
      console.error(`Failed to create user '${user.username}':`, error);
    }
  }

  console.log('User setup complete.');
  process.exit();
}

setupUsers();
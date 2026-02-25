const fs = require('fs');
const path = require('path');
const pool = require('./pool');

async function initializeDatabase() {
  const schemaPath = path.join(__dirname, '..', '..', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf-8');

  try {
    await pool.query(schema);
    console.log('Database schema initialized successfully.');
  } catch (err) {
    console.error('Failed to initialize database schema:', err.message);
    throw err;
  }
}

// Run directly if invoked as a script
if (require.main === module) {
  initializeDatabase()
    .then(() => {
      console.log('Done.');
      process.exit(0);
    })
    .catch(() => process.exit(1));
}

module.exports = { initializeDatabase };

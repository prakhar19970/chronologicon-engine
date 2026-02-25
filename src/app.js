const express = require('express');
const cors = require('cors');
require('dotenv').config();

const { initializeDatabase } = require('./db/init');
const eventsRouter = require('./routes/events');
const timelineRouter = require('./routes/timeline');
const insightsRouter = require('./routes/insights');

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Middleware ──────────────────────────────────────────────────────────────

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ─── Routes ─────────────────────────────────────────────────────────────────

app.use('/api/events', eventsRouter);
app.use('/api/timeline', timelineRouter);
app.use('/api/insights', insightsRouter);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ status: 'Error', message: 'Route not found' });
});

// Global error handler
app.use((err, req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ status: 'Error', message: 'Internal server error' });
});

// ─── Start Server ───────────────────────────────────────────────────────────

async function start() {
  try {
    await initializeDatabase();
    app.listen(PORT, () => {
      console.log(`Chronologicon Engine running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

start();

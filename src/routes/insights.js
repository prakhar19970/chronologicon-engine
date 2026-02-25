const express = require('express');
const {
  getOverlappingEvents,
  getTemporalGaps,
  getEventInfluencePath,
} = require('../services/eventService');

const router = express.Router();

/**
 * GET /api/insights/overlapping-events
 * Returns all distinct event pairs with overlapping timeframes.
 * Optional query params: startDate, endDate
 */
router.get('/overlapping-events', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const result = await getOverlappingEvents(startDate, endDate);
    return res.status(200).json(result);
  } catch (err) {
    console.error('Overlapping events error:', err);
    return res.status(500).json({ status: 'Error', message: err.message });
  }
});

/**
 * GET /api/insights/temporal-gaps
 * Finds the largest continuous temporal gap in recorded events within a date range.
 * Required query params: startDate, endDate
 */
router.get('/temporal-gaps', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({
        status: 'Error',
        message: 'Both startDate and endDate query parameters are required.',
      });
    }

    const result = await getTemporalGaps(startDate, endDate);
    return res.status(200).json(result);
  } catch (err) {
    console.error('Temporal gaps error:', err);
    return res.status(500).json({ status: 'Error', message: err.message });
  }
});

/**
 * GET /api/insights/event-influence
 * Calculates the shortest temporal path (minimum total duration)
 * between a source and target event following parent-child relationships.
 * Required query params: sourceEventId, targetEventId
 */
router.get('/event-influence', async (req, res) => {
  try {
    const { sourceEventId, targetEventId } = req.query;

    if (!sourceEventId || !targetEventId) {
      return res.status(400).json({
        status: 'Error',
        message:
          'Both sourceEventId and targetEventId query parameters are required.',
      });
    }

    const result = await getEventInfluencePath(sourceEventId, targetEventId);

    if (!result) {
      return res.status(404).json({
        status: 'Error',
        message: 'One or both event IDs were not found.',
      });
    }

    return res.status(200).json(result);
  } catch (err) {
    console.error('Event influence error:', err);
    return res.status(500).json({ status: 'Error', message: err.message });
  }
});

module.exports = router;

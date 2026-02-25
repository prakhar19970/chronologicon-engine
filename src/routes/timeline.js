const express = require('express');
const { getTimelineTree } = require('../services/eventService');

const router = express.Router();

/**
 * GET /api/timeline/:rootEventId
 * Returns the entire hierarchical timeline starting from a root event,
 * including all direct and indirect child events as a nested JSON structure.
 */
router.get('/:rootEventId', async (req, res) => {
  try {
    const { rootEventId } = req.params;

    // Basic UUID format check
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(rootEventId)) {
      return res.status(400).json({
        status: 'Error',
        message: 'Invalid event ID format. Expected a UUID.',
      });
    }

    const timeline = await getTimelineTree(rootEventId);

    if (!timeline) {
      return res.status(404).json({
        status: 'Error',
        message: `Event not found: ${rootEventId}`,
      });
    }

    return res.status(200).json(timeline);
  } catch (err) {
    console.error('Timeline error:', err);
    return res.status(500).json({ status: 'Error', message: err.message });
  }
});

module.exports = router;

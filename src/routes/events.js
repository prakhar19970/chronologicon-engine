const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const {
  createIngestionJob,
  getJobStatus,
} = require('../services/ingestionManager');
const { searchEvents } = require('../services/eventService');

const router = express.Router();

// Multer setup for file uploads
const upload = multer({ dest: path.join(__dirname, '..', '..', 'uploads') });

/**
 * POST /api/events/ingest
 * Initiates ingestion of historical event data.
 * Accepts either a file upload (multipart/form-data) or a JSON body with { filePath }.
 */
router.post('/ingest', upload.single('file'), (req, res) => {
  let filePath;

  if (req.file) {
    // File was uploaded via multipart/form-data
    filePath = req.file.path;
  } else if (req.body && req.body.filePath) {
    // Server-side file path provided in JSON body
    filePath = path.resolve(req.body.filePath);

    if (!fs.existsSync(filePath)) {
      return res.status(400).json({
        status: 'Error',
        message: `File not found at path: ${req.body.filePath}`,
      });
    }
  } else {
    return res.status(400).json({
      status: 'Error',
      message:
        'No file provided. Upload a file or provide a filePath in the JSON body.',
    });
  }

  const jobId = createIngestionJob(filePath);

  return res.status(202).json({
    status: 'Ingestion initiated',
    jobId,
    message: `Check /api/events/ingestion-status/${jobId} for updates.`,
  });
});

/**
 * GET /api/events/ingestion-status/:jobId
 * Returns the current status and progress of an ingestion job.
 */
router.get('/ingestion-status/:jobId', (req, res) => {
  const { jobId } = req.params;
  const job = getJobStatus(jobId);

  if (!job) {
    return res.status(404).json({
      status: 'Error',
      message: `Job not found: ${jobId}`,
    });
  }

  const response = {
    jobId: job.jobId,
    status: job.status,
    processedLines: job.processedLines,
    errorLines: job.errorLines,
    totalLines: job.totalLines,
    errors: job.errors,
  };

  if (job.status === 'COMPLETED' || job.status === 'FAILED') {
    response.startTime = job.startTime;
    response.endTime = job.endTime;
  }

  return res.status(200).json(response);
});

/**
 * GET /api/events/search
 * Searches events with optional name, date range, pagination, and sorting.
 */
router.get('/search', async (req, res) => {
  try {
    const {
      name,
      start_date_after,
      end_date_before,
      sortBy,
      sortOrder,
      page,
      limit,
    } = req.query;

    const result = await searchEvents({
      name,
      start_date_after,
      end_date_before,
      sortBy,
      sortOrder,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 10,
    });

    return res.status(200).json(result);
  } catch (err) {
    console.error('Search error:', err);
    return res.status(500).json({ status: 'Error', message: err.message });
  }
});

module.exports = router;

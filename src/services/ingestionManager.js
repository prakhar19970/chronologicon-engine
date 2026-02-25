const { randomUUID } = require('crypto');
const { parseFile } = require('./fileParser');
const { insertEvents } = require('./eventService');

/**
 * In-memory store for ingestion jobs.
 * Key: jobId, Value: job state object.
 */
const jobs = new Map();

/**
 * Creates and starts an ingestion job.
 * Returns the job ID immediately; processing happens asynchronously.
 */
function createIngestionJob(filePath) {
  const jobId = `ingest-job-${randomUUID().split('-').slice(0, 2).join('-')}`;

  const job = {
    jobId,
    status: 'PROCESSING',
    processedLines: 0,
    errorLines: 0,
    totalLines: 0,
    errors: [],
    startTime: new Date().toISOString(),
    endTime: null,
  };

  jobs.set(jobId, job);

  // Fire-and-forget async processing
  processJob(jobId, filePath);

  return jobId;
}

/**
 * Background processing: parse the file, insert valid events, update job status.
 */
async function processJob(jobId, filePath) {
  const job = jobs.get(jobId);

  try {
    const { events, errors, totalLines } = await parseFile(filePath);

    job.totalLines = totalLines;
    job.errors = errors;
    job.errorLines = errors.length;

    if (events.length > 0) {
      // Sort events so that parents come before children to avoid FK violations.
      // Events with no parent go first, then order by start_date.
      const sorted = topologicalSort(events);
      await insertEvents(sorted);
    }

    job.processedLines = events.length;
    job.status = 'COMPLETED';
    job.endTime = new Date().toISOString();
  } catch (err) {
    job.status = 'FAILED';
    job.errors.push(`System error: ${err.message}`);
    job.endTime = new Date().toISOString();
    console.error(`Ingestion job ${jobId} failed:`, err);
  }
}

/**
 * Topological sort: ensures parents are inserted before their children.
 * Falls back to original order for any events not part of a clear tree.
 */
function topologicalSort(events) {
  const eventMap = new Map();
  events.forEach((e) => eventMap.set(e.event_id, e));

  const visited = new Set();
  const result = [];

  function visit(event) {
    if (visited.has(event.event_id)) return;
    visited.add(event.event_id);

    // If this event has a parent that is also in the batch, insert parent first
    if (event.parent_event_id && eventMap.has(event.parent_event_id)) {
      visit(eventMap.get(event.parent_event_id));
    }

    result.push(event);
  }

  events.forEach((e) => visit(e));
  return result;
}

/**
 * Retrieves job status by ID.
 */
function getJobStatus(jobId) {
  return jobs.get(jobId) || null;
}

module.exports = { createIngestionJob, getJobStatus };

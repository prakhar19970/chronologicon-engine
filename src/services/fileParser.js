const fs = require('fs');
const readline = require('readline');

/**
 * UUID v4 format regex (loose — accepts any hex in UUID structure).
 */
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates whether a string is a valid ISO 8601 date.
 * Returns the parsed Date object or null if invalid.
 */
function parseISODate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;

  // Reject common non-ISO formats (e.g. 2023/01/03 10:00)
  if (/^\d{4}\//.test(dateStr)) return null;

  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;

  return d;
}

/**
 * Calculates duration in minutes between two Date objects.
 */
function calcDurationMinutes(start, end) {
  return Math.round((end.getTime() - start.getTime()) / 60000);
}

/**
 * Parses a single line of the ingestion file.
 *
 * Supported formats:
 *   6 fields: EVENT_ID|EVENT_NAME|START_DATE|END_DATE|PARENT_ID_OR_NULL|DESCRIPTION
 *   7 fields: EVENT_ID|EVENT_NAME|START_DATE|END_DATE|PARENT_ID_OR_NULL|EXTRA_FIELD|DESCRIPTION
 *
 * Returns { event, error } — exactly one will be non-null.
 */
function parseLine(line, lineNumber) {
  if (!line || !line.trim()) {
    return { event: null, error: null }; // skip blank lines silently
  }

  const parts = line.split('|');

  // Must have at least 6 fields
  if (parts.length < 6) {
    return {
      event: null,
      error: `Line ${lineNumber}: Malformed entry (expected at least 6 fields, got ${parts.length}): '${line.substring(0, 120)}'`,
    };
  }

  const eventId = parts[0].trim();
  const eventName = parts[1].trim();
  const startDateStr = parts[2].trim();
  const endDateStr = parts[3].trim();
  const parentIdRaw = parts[4].trim();

  // Handle 7-field format (extra column before description)
  let description;
  let metadata = {};
  if (parts.length === 7) {
    // Extra field (e.g. researchValue) goes into metadata
    const extraField = parts[5].trim();
    description = parts[6].trim() || null;

    // Try to parse as a number; store in metadata either way
    const numVal = Number(extraField);
    if (!isNaN(numVal) && extraField !== '') {
      metadata.researchValue = numVal;
    } else {
      metadata.extraField = extraField;
    }
  } else {
    // Standard 6-field or more — join remaining as description
    description = parts.slice(5).join('|').trim() || null;
  }

  // Validate event_id as UUID
  if (!UUID_REGEX.test(eventId)) {
    return {
      event: null,
      error: `Line ${lineNumber}: Invalid UUID for event_id: '${eventId}'`,
    };
  }

  // Validate dates
  const startDate = parseISODate(startDateStr);
  if (!startDate) {
    return {
      event: null,
      error: `Line ${lineNumber}: Invalid date format for event '${eventName}': '${startDateStr}'`,
    };
  }

  const endDate = parseISODate(endDateStr);
  if (!endDate) {
    return {
      event: null,
      error: `Line ${lineNumber}: Invalid date format for event '${eventName}': '${endDateStr}'`,
    };
  }

  if (endDate < startDate) {
    return {
      event: null,
      error: `Line ${lineNumber}: end_date is before start_date for event '${eventName}'`,
    };
  }

  // Validate parent_event_id
  let parentEventId = null;
  if (parentIdRaw && parentIdRaw.toUpperCase() !== 'NULL') {
    if (!UUID_REGEX.test(parentIdRaw)) {
      return {
        event: null,
        error: `Line ${lineNumber}: Invalid UUID for parent_event_id: '${parentIdRaw}'`,
      };
    }
    parentEventId = parentIdRaw;
  }

  const durationMinutes = calcDurationMinutes(startDate, endDate);

  return {
    event: {
      event_id: eventId,
      event_name: eventName,
      description,
      start_date: startDate.toISOString(),
      end_date: endDate.toISOString(),
      duration_minutes: durationMinutes,
      parent_event_id: parentEventId,
      metadata,
    },
    error: null,
  };
}

/**
 * Parses an entire file, streaming line by line.
 * Returns a Promise that resolves to { events, errors, totalLines }.
 */
function parseFile(filePath) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(filePath)) {
      return reject(new Error(`File not found: ${filePath}`));
    }

    const events = [];
    const errors = [];
    let lineNumber = 0;
    let headerSkipped = false;

    const rl = readline.createInterface({
      input: fs.createReadStream(filePath, { encoding: 'utf-8' }),
      crlfDelay: Infinity,
    });

    rl.on('line', (line) => {
      lineNumber++;

      // Skip header row if it starts with known header keywords
      if (!headerSkipped) {
        const lower = line.toLowerCase().trim();
        if (
          lower.startsWith('eventid') ||
          lower.startsWith('event_id') ||
          lower.startsWith('id|')
        ) {
          headerSkipped = true;
          return;
        }
        headerSkipped = true;
      }

      const { event, error } = parseLine(line, lineNumber);
      if (error) errors.push(error);
      if (event) events.push(event);
    });

    rl.on('close', () => {
      resolve({ events, errors, totalLines: lineNumber });
    });

    rl.on('error', (err) => {
      reject(err);
    });
  });
}

module.exports = { parseFile, parseLine, parseISODate, UUID_REGEX };

const pool = require('../db/pool');

/* ──────────────────────────── INSERT EVENTS ──────────────────────────── */

/**
 * Batch-inserts an array of event objects into the database.
 * Uses ON CONFLICT to skip duplicates silently.
 */
async function insertEvents(events) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const e of events) {
      await client.query(
        `INSERT INTO historical_events
           (event_id, event_name, description, start_date, end_date,
            duration_minutes, parent_event_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (event_id) DO NOTHING`,
        [
          e.event_id,
          e.event_name,
          e.description,
          e.start_date,
          e.end_date,
          e.duration_minutes,
          e.parent_event_id,
          JSON.stringify(e.metadata),
        ]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/* ──────────────────────────── TIMELINE TREE ──────────────────────────── */

/**
 * Retrieves the full hierarchical timeline starting from a root event.
 * Uses PostgreSQL WITH RECURSIVE to fetch all descendants in one query,
 * then assembles the tree in JavaScript.
 */
async function getTimelineTree(rootEventId) {
  // First get the root event itself
  const rootResult = await pool.query(
    'SELECT * FROM historical_events WHERE event_id = $1',
    [rootEventId]
  );

  if (rootResult.rows.length === 0) return null;

  // Recursive CTE to get all descendants
  const descendantsResult = await pool.query(
    `WITH RECURSIVE event_tree AS (
       SELECT * FROM historical_events WHERE parent_event_id = $1
       UNION ALL
       SELECT he.*
       FROM historical_events he
       INNER JOIN event_tree et ON he.parent_event_id = et.event_id
     )
     SELECT * FROM event_tree
     ORDER BY start_date ASC`,
    [rootEventId]
  );

  const root = formatEvent(rootResult.rows[0]);
  const allDescendants = descendantsResult.rows.map(formatEvent);

  // Build nested tree
  root.children = buildTree(root.event_id, allDescendants);
  return root;
}

/**
 * Recursively builds a nested children array from a flat list of events.
 */
function buildTree(parentId, allEvents) {
  const children = allEvents.filter((e) => e.parent_event_id === parentId);
  return children.map((child) => ({
    ...child,
    children: buildTree(child.event_id, allEvents),
  }));
}

/**
 * Formats a raw DB row into the API response shape.
 */
function formatEvent(row) {
  return {
    event_id: row.event_id,
    event_name: row.event_name,
    description: row.description,
    start_date: row.start_date,
    end_date: row.end_date,
    duration_minutes: row.duration_minutes,
    parent_event_id: row.parent_event_id,
  };
}

/* ──────────────────────────── SEARCH EVENTS ──────────────────────────── */

/**
 * Searches events with optional filters, pagination, and sorting.
 */
async function searchEvents({
  name,
  start_date_after,
  end_date_before,
  sortBy = 'start_date',
  sortOrder = 'asc',
  page = 1,
  limit = 10,
}) {
  const conditions = [];
  const params = [];
  let paramIndex = 1;

  if (name) {
    conditions.push(`event_name ILIKE $${paramIndex}`);
    params.push(`%${name}%`);
    paramIndex++;
  }

  if (start_date_after) {
    conditions.push(`start_date > $${paramIndex}`);
    params.push(start_date_after);
    paramIndex++;
  }

  if (end_date_before) {
    conditions.push(`end_date < $${paramIndex}`);
    params.push(end_date_before);
    paramIndex++;
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  // Whitelist sortable columns to prevent SQL injection
  const allowedSortColumns = [
    'start_date',
    'end_date',
    'event_name',
    'duration_minutes',
  ];
  const safeSort = allowedSortColumns.includes(sortBy) ? sortBy : 'start_date';
  const safeOrder = sortOrder.toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const offset = (page - 1) * limit;

  // Count query
  const countResult = await pool.query(
    `SELECT COUNT(*) FROM historical_events ${whereClause}`,
    params
  );
  const totalEvents = parseInt(countResult.rows[0].count, 10);

  // Data query
  const dataResult = await pool.query(
    `SELECT event_id, event_name, description, start_date, end_date,
            duration_minutes, parent_event_id
     FROM historical_events
     ${whereClause}
     ORDER BY ${safeSort} ${safeOrder}
     LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
    [...params, limit, offset]
  );

  return {
    totalEvents,
    page,
    limit,
    events: dataResult.rows,
  };
}

/* ──────────────────── OVERLAPPING EVENTS ──────────────────── */

/**
 * Finds all distinct pairs of events with overlapping timeframes
 * within an optional date range.
 *
 * Two events overlap when: A.start_date < B.end_date AND A.end_date > B.start_date
 */
async function getOverlappingEvents(startDate, endDate) {
  let dateFilter = '';
  const params = [];

  if (startDate && endDate) {
    dateFilter = `WHERE a.start_date >= $1 AND a.end_date <= $2
                    AND b.start_date >= $1 AND b.end_date <= $2`;
    params.push(startDate, endDate);
  }

  const result = await pool.query(
    `SELECT
       a.event_id AS a_id, a.event_name AS a_name,
       a.start_date AS a_start, a.end_date AS a_end,
       b.event_id AS b_id, b.event_name AS b_name,
       b.start_date AS b_start, b.end_date AS b_end
     FROM historical_events a
     JOIN historical_events b
       ON a.event_id < b.event_id
       AND a.start_date < b.end_date
       AND a.end_date > b.start_date
     ${dateFilter}
     ORDER BY a.start_date ASC`,
    params
  );

  return result.rows.map((row) => {
    // Overlap = min(a_end, b_end) - max(a_start, b_start)
    const overlapStart = new Date(
      Math.max(new Date(row.a_start).getTime(), new Date(row.b_start).getTime())
    );
    const overlapEnd = new Date(
      Math.min(new Date(row.a_end).getTime(), new Date(row.b_end).getTime())
    );
    const overlapMinutes = Math.round(
      (overlapEnd.getTime() - overlapStart.getTime()) / 60000
    );

    return {
      overlappingEventPairs: [
        {
          event_id: row.a_id,
          event_name: row.a_name,
          start_date: row.a_start,
          end_date: row.a_end,
        },
        {
          event_id: row.b_id,
          event_name: row.b_name,
          start_date: row.b_start,
          end_date: row.b_end,
        },
      ],
      overlap_duration_minutes: overlapMinutes,
    };
  });
}

/* ──────────────────── TEMPORAL GAP FINDER ──────────────────── */

/**
 * Finds the largest continuous gap in recorded events within a date range.
 *
 * Approach:
 *   1. Fetch all events in the range, sorted by start_date.
 *   2. Merge overlapping intervals.
 *   3. Find the largest gap between merged intervals.
 */
async function getTemporalGaps(startDate, endDate) {
  const result = await pool.query(
    `SELECT event_id, event_name, start_date, end_date
     FROM historical_events
     WHERE start_date < $2 AND end_date > $1
     ORDER BY start_date ASC`,
    [startDate, endDate]
  );

  const events = result.rows;

  if (events.length < 2) {
    return {
      largestGap: null,
      message:
        'No significant temporal gaps found within the specified range, or too few events.',
    };
  }

  // Clip events to the query range and merge overlapping intervals
  const intervals = events.map((e) => ({
    start: Math.max(new Date(e.start_date).getTime(), new Date(startDate).getTime()),
    end: Math.min(new Date(e.end_date).getTime(), new Date(endDate).getTime()),
    event: e,
  }));

  // Merge overlapping/adjacent intervals
  const merged = [];
  let current = { ...intervals[0] };

  for (let i = 1; i < intervals.length; i++) {
    if (intervals[i].start <= current.end) {
      // Overlapping or adjacent — extend
      if (intervals[i].end > current.end) {
        current.end = intervals[i].end;
        current.endEvent = intervals[i].event;
      }
    } else {
      merged.push(current);
      current = { ...intervals[i] };
    }
  }
  merged.push(current);

  // Find the largest gap between merged intervals
  let largestGap = null;
  let maxGap = 0;

  for (let i = 1; i < merged.length; i++) {
    const gapStart = merged[i - 1].end;
    const gapEnd = merged[i].start;
    const gapMs = gapEnd - gapStart;

    if (gapMs > maxGap) {
      maxGap = gapMs;
      largestGap = {
        startOfGap: new Date(gapStart).toISOString(),
        endOfGap: new Date(gapEnd).toISOString(),
        durationMinutes: Math.round(gapMs / 60000),
        precedingEvent: {
          event_id: (merged[i - 1].endEvent || merged[i - 1].event).event_id,
          event_name: (merged[i - 1].endEvent || merged[i - 1].event).event_name,
          end_date: (merged[i - 1].endEvent || merged[i - 1].event).end_date,
        },
        succeedingEvent: {
          event_id: merged[i].event.event_id,
          event_name: merged[i].event.event_name,
          start_date: merged[i].event.start_date,
        },
      };
    }
  }

  // Also check gap between range start and first event, and last event and range end
  const firstGap = merged[0].start - new Date(startDate).getTime();
  if (firstGap > maxGap) {
    maxGap = firstGap;
    largestGap = {
      startOfGap: new Date(startDate).toISOString(),
      endOfGap: new Date(merged[0].start).toISOString(),
      durationMinutes: Math.round(firstGap / 60000),
      precedingEvent: null,
      succeedingEvent: {
        event_id: merged[0].event.event_id,
        event_name: merged[0].event.event_name,
        start_date: merged[0].event.start_date,
      },
    };
  }

  const lastGap = new Date(endDate).getTime() - merged[merged.length - 1].end;
  if (lastGap > maxGap) {
    maxGap = lastGap;
    const lastMerged = merged[merged.length - 1];
    largestGap = {
      startOfGap: new Date(lastMerged.end).toISOString(),
      endOfGap: new Date(endDate).toISOString(),
      durationMinutes: Math.round(lastGap / 60000),
      precedingEvent: {
        event_id: (lastMerged.endEvent || lastMerged.event).event_id,
        event_name: (lastMerged.endEvent || lastMerged.event).event_name,
        end_date: (lastMerged.endEvent || lastMerged.event).end_date,
      },
      succeedingEvent: null,
    };
  }

  if (!largestGap || maxGap <= 0) {
    return {
      largestGap: null,
      message:
        'No significant temporal gaps found within the specified range, or too few events.',
    };
  }

  return {
    largestGap,
    message: 'Largest temporal gap identified.',
  };
}

/* ──────────────── EVENT INFLUENCE SPREADER (Dijkstra) ──────────────── */

/**
 * Finds the shortest path (minimum total duration) between source and target events,
 * following parent-child relationships bidirectionally.
 *
 * Uses Dijkstra's algorithm where edge weight = event duration_minutes.
 */
async function getEventInfluencePath(sourceEventId, targetEventId) {
  // Load all events to build the adjacency graph
  const result = await pool.query(
    'SELECT event_id, event_name, duration_minutes, parent_event_id FROM historical_events'
  );

  const events = result.rows;
  const eventMap = new Map();
  const adjacency = new Map(); // event_id -> [ neighbor_event_ids ]

  events.forEach((e) => {
    eventMap.set(e.event_id, e);
    if (!adjacency.has(e.event_id)) adjacency.set(e.event_id, []);
  });

  // Build undirected adjacency list (parent <-> child)
  events.forEach((e) => {
    if (e.parent_event_id && eventMap.has(e.parent_event_id)) {
      adjacency.get(e.event_id).push(e.parent_event_id);
      adjacency.get(e.parent_event_id).push(e.event_id);
    }
  });

  // Check that both source and target exist
  if (!eventMap.has(sourceEventId) || !eventMap.has(targetEventId)) {
    return null; // event not found
  }

  // Dijkstra's algorithm
  const dist = new Map();     // event_id -> min total duration to reach
  const prev = new Map();     // event_id -> previous event_id on shortest path
  const visited = new Set();

  // Initialize distances
  events.forEach((e) => dist.set(e.event_id, Infinity));
  dist.set(sourceEventId, eventMap.get(sourceEventId).duration_minutes);

  while (true) {
    // Find unvisited node with smallest distance
    let minDist = Infinity;
    let current = null;

    for (const [id, d] of dist) {
      if (!visited.has(id) && d < minDist) {
        minDist = d;
        current = id;
      }
    }

    if (current === null) break; // no reachable unvisited nodes
    if (current === targetEventId) break; // found target

    visited.add(current);

    const neighbors = adjacency.get(current) || [];
    for (const neighbor of neighbors) {
      if (visited.has(neighbor)) continue;

      const neighborDuration = eventMap.get(neighbor).duration_minutes;
      const newDist = dist.get(current) + neighborDuration;

      if (newDist < dist.get(neighbor)) {
        dist.set(neighbor, newDist);
        prev.set(neighbor, current);
      }
    }
  }

  // Reconstruct path
  if (dist.get(targetEventId) === Infinity) {
    return {
      sourceEventId,
      targetEventId,
      shortestPath: [],
      totalDurationMinutes: 0,
      message: 'No temporal path found from source to target event.',
    };
  }

  const path = [];
  let node = targetEventId;
  while (node) {
    const e = eventMap.get(node);
    path.unshift({
      event_id: e.event_id,
      event_name: e.event_name,
      duration_minutes: e.duration_minutes,
    });
    node = prev.get(node) || null;
    if (node === sourceEventId) {
      // Add source
      const src = eventMap.get(sourceEventId);
      path.unshift({
        event_id: src.event_id,
        event_name: src.event_name,
        duration_minutes: src.duration_minutes,
      });
      break;
    }
  }

  return {
    sourceEventId,
    targetEventId,
    shortestPath: path,
    totalDurationMinutes: dist.get(targetEventId),
    message: 'Shortest temporal path found from source to target event.',
  };
}

module.exports = {
  insertEvents,
  getTimelineTree,
  searchEvents,
  getOverlappingEvents,
  getTemporalGaps,
  getEventInfluencePath,
};

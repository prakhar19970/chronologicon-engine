# Chronologicon Engine

A Node.js backend service for ingesting, managing, and querying historical event data to reconstruct and analyze timelines. Built for ArchaeoData Inc.

## Table of Contents

- [Setup Instructions](#setup-instructions)
- [API Documentation](#api-documentation)
- [Design Decisions](#design-decisions)
- [Project Structure](#project-structure)

---

## Setup Instructions

### Prerequisites

- **Node.js** v18+ ([download](https://nodejs.org/))
- **PostgreSQL** v13+ ([download](https://www.postgresql.org/download/))

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Database

Create a PostgreSQL database:

```bash
createdb chronologicon
```

Copy `.env` and adjust credentials if needed:

```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=chronologicon
PORT=3000
```

### 3. Initialize Schema

```bash
npm run db:init
```

This runs `schema.sql` against your database to create the `historical_events` table with all necessary indexes.

### 4. Start the Server

```bash
npm start
```

The server will be available at `http://localhost:3000`.

For development with auto-restart:

```bash
npm run dev
```

---

## API Documentation

### POST /api/events/ingest

Initiates asynchronous ingestion of event data from a text file.

**Option A — JSON body with server file path:**

```bash
curl -X POST http://localhost:3000/api/events/ingest \
  -H "Content-Type: application/json" \
  -d '{"filePath": "./data/sample_historical_data.txt"}'
```

**Option B — File upload (multipart/form-data):**

```bash
curl -X POST http://localhost:3000/api/events/ingest \
  -F "file=@./data/sample_historical_data.txt"
```

**Response (202 Accepted):**

```json
{
  "status": "Ingestion initiated",
  "jobId": "ingest-job-a1b2-c3d4",
  "message": "Check /api/events/ingestion-status/ingest-job-a1b2-c3d4 for updates."
}
```

---

### GET /api/events/ingestion-status/:jobId

Returns the current status of an ingestion job.

```bash
curl http://localhost:3000/api/events/ingestion-status/ingest-job-a1b2-c3d4
```

**Response (200 OK):**

```json
{
  "jobId": "ingest-job-a1b2-c3d4",
  "status": "COMPLETED",
  "processedLines": 27,
  "errorLines": 3,
  "totalLines": 30,
  "errors": [
    "Line 28: Invalid UUID for event_id: 'malformed-id-1'",
    "Line 29: Invalid date format for event 'Incorrect Date Format': '2023/01/03 10:00'",
    "Line 30: Malformed entry (expected at least 6 fields, got 4): 'just|a|few|fields'"
  ],
  "startTime": "2023-06-25T10:00:00Z",
  "endTime": "2023-06-25T10:00:02Z"
}
```

---

### GET /api/timeline/:rootEventId

Returns the complete hierarchical timeline from a root event downward as nested JSON.

```bash
curl http://localhost:3000/api/timeline/a1b2c3d4-e5f6-7890-1234-567890abcdef
```

**Response (200 OK):**

```json
{
  "event_id": "a1b2c3d4-e5f6-7890-1234-567890abcdef",
  "event_name": "Founding of ArchaeoData",
  "description": "Initial establishment of the company, focusing on data salvage.",
  "start_date": "2023-01-01T10:00:00.000Z",
  "end_date": "2023-01-01T11:30:00.000Z",
  "duration_minutes": 90,
  "parent_event_id": null,
  "children": [
    {
      "event_id": "f7e6d5c4-b3a2-1098-7654-3210fedcba98",
      "event_name": "Phase 1 Research",
      "children": [...]
    }
  ]
}
```

---

### GET /api/events/search

Searches events with optional filters, pagination, and sorting.

**Query Parameters:**

| Parameter | Description | Default |
|---|---|---|
| `name` | Partial name match (case-insensitive) | — |
| `start_date_after` | Events starting after this ISO date | — |
| `end_date_before` | Events ending before this ISO date | — |
| `sortBy` | `start_date`, `end_date`, `event_name`, `duration_minutes` | `start_date` |
| `sortOrder` | `asc` or `desc` | `asc` |
| `page` | Page number | 1 |
| `limit` | Results per page | 10 |

```bash
curl "http://localhost:3000/api/events/search?name=phase&sortBy=start_date&sortOrder=asc&page=1&limit=5"
```

**Response (200 OK):**

```json
{
  "totalEvents": 3,
  "page": 1,
  "limit": 5,
  "events": [
    {
      "event_id": "f7e6d5c4-b3a2-1098-7654-3210fedcba98",
      "event_name": "Phase 1 Research",
      "description": "Early research on data fragmentation techniques.",
      "start_date": "2023-01-01T10:30:00.000Z",
      "end_date": "2023-01-01T11:00:00.000Z",
      "duration_minutes": 30,
      "parent_event_id": "a1b2c3d4-e5f6-7890-1234-567890abcdef"
    }
  ]
}
```

---

### GET /api/insights/overlapping-events

Returns all distinct event pairs with overlapping timeframes.

```bash
curl "http://localhost:3000/api/insights/overlapping-events?startDate=2023-01-01T00:00:00Z&endDate=2023-12-31T23:59:59Z"
```

**Response (200 OK):**

```json
[
  {
    "overlappingEventPairs": [
      {
        "event_id": "a1b2c3d4-e5f6-7890-1234-567890abcdef",
        "event_name": "Founding of ArchaeoData",
        "start_date": "2023-01-01T10:00:00.000Z",
        "end_date": "2023-01-01T11:30:00.000Z"
      },
      {
        "event_id": "f7e6d5c4-b3a2-1098-7654-3210fedcba98",
        "event_name": "Phase 1 Research",
        "start_date": "2023-01-01T10:30:00.000Z",
        "end_date": "2023-01-01T11:00:00.000Z"
      }
    ],
    "overlap_duration_minutes": 30
  }
]
```

---

### GET /api/insights/temporal-gaps

Finds the largest continuous gap in recorded events within a specified date range.

```bash
curl "http://localhost:3000/api/insights/temporal-gaps?startDate=2023-01-01T00:00:00Z&endDate=2023-01-20T00:00:00Z"
```

**Response (200 OK):**

```json
{
  "largestGap": {
    "startOfGap": "2023-01-10T16:00:00.000Z",
    "endOfGap": "2023-01-15T09:00:00.000Z",
    "durationMinutes": 6780,
    "precedingEvent": {
      "event_id": "9b8a7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d",
      "event_name": "Marketing Campaign Launch",
      "end_date": "2023-01-10T16:00:00.000Z"
    },
    "succeedingEvent": {
      "event_id": "0d9e8f7a-6b5c-4d3e-2f1a-0b9c8d7e6f5a",
      "event_name": "Customer Onboarding Phase",
      "start_date": "2023-01-15T09:00:00.000Z"
    }
  },
  "message": "Largest temporal gap identified."
}
```

---

### GET /api/insights/event-influence

Calculates the shortest temporal path (minimum total duration) between two events via parent-child relationships. Uses Dijkstra's algorithm.

```bash
curl "http://localhost:3000/api/insights/event-influence?sourceEventId=d1e2f3a4-b5c6-7d8e-9f0a-1b2c3d4e5f6a&targetEventId=c6d7e8f9-a0b1-c2d3-e4f5-a6b7c8d9e0f1"
```

**Response (200 OK — Path Found):**

```json
{
  "sourceEventId": "d1e2f3a4-b5c6-7d8e-9f0a-1b2c3d4e5f6a",
  "targetEventId": "c6d7e8f9-a0b1-c2d3-e4f5-a6b7c8d9e0f1",
  "shortestPath": [
    { "event_id": "d1e2f3a4-...", "event_name": "Project Gaia Initiation", "duration_minutes": 60 },
    { "event_id": "a4b5c6d7-...", "event_name": "Algorithm Development", "duration_minutes": 480 },
    { "event_id": "b5c6d7e8-...", "event_name": "Model Training", "duration_minutes": 960 },
    { "event_id": "c6d7e8f9-...", "event_name": "Deployment Planning", "duration_minutes": 180 }
  ],
  "totalDurationMinutes": 1680,
  "message": "Shortest temporal path found from source to target event."
}
```

**Response (200 OK — No Path):**

```json
{
  "sourceEventId": "9b8a7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d",
  "targetEventId": "c8d7e6f5-a4b3-2109-8765-4321fedcba98",
  "shortestPath": [],
  "totalDurationMinutes": 0,
  "message": "No temporal path found from source to target event."
}
```

---

## Design Decisions

### Architecture

The project follows a **layered architecture** with clear separation of concerns:

```
src/
├── app.js            # Express setup, middleware, route mounting
├── db/
│   ├── pool.js       # PostgreSQL connection pool
│   └── init.js       # Schema initialization
├── services/
│   ├── fileParser.js      # Line-by-line file parsing with validation
│   ├── ingestionManager.js # Async job management
│   └── eventService.js     # Data access layer (all DB queries)
└── routes/
    ├── events.js     # /api/events/* endpoints
    ├── timeline.js   # /api/timeline/* endpoints
    └── insights.js   # /api/insights/* endpoints
```

### Database Design

- **Single table** (`historical_events`) with a self-referencing foreign key (`parent_event_id`) to represent the event hierarchy, which is the simplest relational model for tree-structured data.
- **`duration_minutes`** is calculated in application logic during ingestion and stored for quick access, avoiding runtime computation on every query.
- **`metadata` (JSONB)** captures unstructured data like source file info or extra columns, keeping the schema flexible.
- **Indexes** on `start_date`, `end_date`, and `parent_event_id` accelerate the most common queries (date range filtering, tree traversal).

### File Ingestion

- **Streaming with `readline`** processes files line-by-line without loading the entire file into memory, making it suitable for large datasets.
- **Asynchronous job model**: `POST /ingest` returns immediately with a job ID (202 Accepted). Processing runs in the background. Clients poll `/ingestion-status/:jobId` for progress.
- **Topological sorting** before insertion ensures parent events are inserted before their children, preventing foreign key constraint violations.
- **Robust validation**: Each line is validated for field count, UUID format, ISO date format, and date ordering. Malformed lines are collected as errors but never stop the overall process.

### Timeline (Recursive Query)

Uses PostgreSQL's `WITH RECURSIVE` CTE to fetch the entire subtree of an event in a single query, then assembles the nested JSON tree structure in JavaScript. This avoids N+1 query problems.

### Temporal Gap Finder

Implements an **interval merging algorithm**:
1. Fetch all events in the date range, sorted by start date.
2. Merge overlapping/adjacent intervals into contiguous blocks.
3. Find the largest gap between consecutive blocks.

This approach correctly handles overlapping events (e.g., two events that occur at the same time should not create a false gap).

### Event Influence Spreader

Implements **Dijkstra's shortest-path algorithm** on the parent-child graph where edge weights are event durations. The graph is treated as undirected (bidirectional traversal between parent and child) since the assignment describes finding any valid path through the hierarchy.

### Error Handling

- All routes wrap async operations in try-catch with consistent JSON error responses.
- The file parser isolates per-line errors without aborting the batch.
- Database operations use transactions with rollback on failure.

---

## Project Structure

```
chronologicon-engine/
├── data/
│   └── sample_historical_data.txt
├── schema.sql
├── package.json
├── .env
├── .gitignore
├── README.md
└── src/
    ├── app.js
    ├── db/
    │   ├── pool.js
    │   └── init.js
    ├── services/
    │   ├── fileParser.js
    │   ├── ingestionManager.js
    │   └── eventService.js
    └── routes/
        ├── events.js
        ├── timeline.js
        └── insights.js
```

-- Chronologicon Engine Database Schema
-- DDL Script for PostgreSQL

-- Enable UUID extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Drop table if exists (for clean re-initialization)
DROP TABLE IF EXISTS historical_events CASCADE;

-- Create the historical_events table
CREATE TABLE historical_events (
    event_id        UUID PRIMARY KEY,
    event_name      VARCHAR(512) NOT NULL,
    description     TEXT,
    start_date      TIMESTAMPTZ NOT NULL,
    end_date        TIMESTAMPTZ NOT NULL,
    duration_minutes INTEGER NOT NULL,
    parent_event_id UUID REFERENCES historical_events(event_id) ON DELETE SET NULL,
    metadata        JSONB DEFAULT '{}'::jsonb,

    -- Ensure end_date is not before start_date
    CONSTRAINT chk_dates CHECK (end_date >= start_date)
);

-- Indexes for frequently queried columns
CREATE INDEX idx_events_start_date ON historical_events (start_date);
CREATE INDEX idx_events_end_date ON historical_events (end_date);
CREATE INDEX idx_events_parent_id ON historical_events (parent_event_id);
CREATE INDEX idx_events_name ON historical_events (event_name);

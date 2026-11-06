-- Anonymous operational events from the app. No column can hold an id.
CREATE DATABASE IF NOT EXISTS telemetry;

CREATE TABLE IF NOT EXISTS telemetry.mobile_events
(
    timestamp DateTime CODEC(Delta, ZSTD),
    name LowCardinality(String),
    operation LowCardinality(String),
    outcome LowCardinality(String),
    platform LowCardinality(String),
    release LowCardinality(String),
    duration_ms Nullable(Float64),
    count UInt32 DEFAULT 1
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(timestamp)
ORDER BY (name, operation, timestamp)
TTL timestamp + INTERVAL 90 DAY;

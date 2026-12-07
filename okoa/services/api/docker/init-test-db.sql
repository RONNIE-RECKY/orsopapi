-- Separate database for the integration tests, which drop and recreate its schema.
CREATE DATABASE okoa_test OWNER okoa;
\connect okoa_test
CREATE EXTENSION IF NOT EXISTS postgis;

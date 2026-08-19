CREATE DATABASE IF NOT EXISTS service_db;
USE service_db;

CREATE TABLE IF NOT EXISTS workers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100),
    service_type VARCHAR(50), -- Plumber, Electrician etc.
    experience INT,
    city VARCHAR(50),
    phone_number VARCHAR(15), -- Yeh hidden rahega
    price_to_unlock INT DEFAULT 50
);
-- This script sets up the database schema for the FreshBites application.

-- Drop tables in the correct order to avoid foreign key constraint errors.
-- Tables with foreign keys must be dropped before the tables they reference.
DROP TABLE IF EXISTS sale_items;
DROP TABLE IF EXISTS sales;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS expenses;
DROP TABLE IF EXISTS menu_items;
DROP TABLE IF EXISTS users;

-- Table to store user accounts
CREATE TABLE users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'staff'
) COMMENT 'Stores user login information and roles.';

-- Table to store menu items
CREATE TABLE menu_items (
    item_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE,
    price NUMERIC(10, 2) NOT NULL,
    image_url VARCHAR(255) DEFAULT NULL -- New column for image URL
) COMMENT 'Stores all available food and drink items.';

-- Table to store customer orders
CREATE TABLE orders (
    order_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_name VARCHAR(255),
    customer_contact VARCHAR(255),
    total_amount NUMERIC(10, 2) NOT NULL,
    order_status VARCHAR(50) NOT NULL DEFAULT 'received', -- e.g., received, preparing, ready, delivered
    order_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    payment_method VARCHAR(50) NOT NULL,
    dispatcher_name VARCHAR(255) DEFAULT NULL,
    dispatcher_contact VARCHAR(255) DEFAULT NULL
) COMMENT 'Stores information about online customer orders.';

-- Table to store the items included in each online order
CREATE TABLE order_items (
    order_item_id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    item_id INT NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price NUMERIC(10, 2) NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE CASCADE, -- If an order is deleted, its items are also deleted.
    FOREIGN KEY (item_id) REFERENCES menu_items(item_id) -- Ensures item exists in the menu.
) COMMENT 'Junction table for items within an online order.';

-- Table to store in-person sales
CREATE TABLE sales (
    sale_id INT AUTO_INCREMENT PRIMARY KEY,
    total_amount NUMERIC(10, 2) NOT NULL,
    payment_method VARCHAR(50) NOT NULL,
    sale_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) COMMENT 'Stores records of in-person (Point of Sale) transactions.';

-- Table to store items for each in-person sale
CREATE TABLE sale_items (
    sale_item_id INT AUTO_INCREMENT PRIMARY KEY,
    sale_id INT NOT NULL,
    product_name VARCHAR(255) NOT NULL, -- Storing name directly as per application logic
    quantity INT NOT NULL,
    unit_price NUMERIC(10, 2) NOT NULL,
    FOREIGN KEY (sale_id) REFERENCES sales(sale_id) ON DELETE CASCADE
) COMMENT 'Junction table for items within an in-person sale.';

-- Table to store business expenses
CREATE TABLE expenses (
    expense_id INT AUTO_INCREMENT PRIMARY KEY,
    description VARCHAR(255) NOT NULL,
    amount NUMERIC(10, 2) NOT NULL,
    category VARCHAR(100) NOT NULL,
    expense_date DATE NOT NULL
) COMMENT 'Stores all business-related expenses.';

-- You might want to insert a default owner user to be able to log in after migration
-- INSERT INTO users (username, password_hash, role) VALUES ('owner', '<hashed_password>', 'owner');
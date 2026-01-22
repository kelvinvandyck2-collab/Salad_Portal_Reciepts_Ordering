const express = require('express');
const path = require('path');
const db = require('./db'); // Assuming db connection is shared
require('dotenv').config();
const cors = require('cors');

const app = express();
const CUSTOMER_PORT = process.env.CUSTOMER_PORT || 8081; // New port for customer-facing pages

// CORS Configuration to allow requests from the admin server
const corsOptions = {
  origin: 'http://localhost:8080',
  optionsSuccessStatus: 200
};
app.use(cors(corsOptions));

// This will parse incoming JSON requests
app.use(express.json());
// This will parse incoming form data
app.use(express.urlencoded({ extended: true }));

// Redirect root to the order page
app.get('/', (req, res) => {
    res.redirect('/order.html');
});

// Serve static files from the customer_pages directory
app.use(express.static(path.join(__dirname, 'customer_pages')));

// Explicitly serve customer-receipt.html from the root directory to fix tracking link
app.get('/customer-receipt.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'customer-receipt.html'));
});

// --- Customer-facing API Routes ---

// POST /api/orders - Create a new order (from customer page)
app.post('/api/orders', async (req, res) => {
    const { customer_name, customer_contact, payment_method, items } = req.body;

    if (!customer_name || !payment_method || !items || items.length === 0) {
        return res.status(400).json({ error: 'Missing required order fields.' });
    }

    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();

        // Fetch prices from the database to calculate total
        // Note: The menu API is on the main server (port 8080), but this server needs to query the DB directly
        const itemIds = items.map(item => item.item_id);
        const [menuItems] = await connection.query('SELECT item_id, price FROM menu_items WHERE item_id IN (?)', [itemIds]);

        const priceMap = new Map(menuItems.map(item => [item.item_id, item.price]));

        let totalAmount = 0;
        for (const item of items) {
            const price = priceMap.get(parseInt(item.item_id));
            if (price === undefined) {
                throw new Error(`Item with ID ${item.item_id} not found.`);
            }
            totalAmount += price * item.quantity;
        }

        // Insert into orders table
        const orderQuery = 'INSERT INTO orders (customer_name, customer_contact, total_amount, payment_method) VALUES (?, ?, ?, ?)';
        const [orderResult] = await connection.query(orderQuery, [customer_name, customer_contact, totalAmount, payment_method]);
        const newOrderId = orderResult.insertId;

        // Insert each item into order_items table
        for (const item of items) {
            const unitPrice = priceMap.get(parseInt(item.item_id));
            const itemQuery = 'INSERT INTO order_items (order_id, item_id, quantity, unit_price) VALUES (?, ?, ?, ?)';
            await connection.query(itemQuery, [newOrderId, item.item_id, item.quantity, unitPrice]);
        }

        await connection.commit();
        res.status(201).json({ message: 'Order placed successfully!', orderId: newOrderId });

    } catch (err) {
        if (connection) await connection.rollback();
        console.error('Error placing order:', err);
        res.status(500).json({ error: 'Failed to place order.' });
    } finally {
        if (connection) connection.release();
    }
});

// GET /api/orders/:id/status - Get status for a single order (for tracking page)
app.get('/api/orders/:id/status', async (req, res) => {
    const orderId = parseInt(req.params.id, 10);
    if (isNaN(orderId)) {
        return res.status(400).json({ error: 'Invalid order ID format.' });
    }
    try {
        const [result] = await db.promise().query('SELECT order_status as status FROM orders WHERE order_id = ?', [orderId]);
        if (result.length === 0) {
            return res.status(404).json({ error: `Order with ID ${orderId} not found.` });
        }
        res.json(result[0]);
    } catch (err) {
        console.error(`Error fetching status for order ${orderId}:`, err);
        res.status(500).json({ error: 'Failed to fetch order status' });
    }
});

// GET /api/orders/:id - Get full details for a single order (for customer receipt page)
app.get('/api/orders/:id', async (req, res) => {
    const { id } = req.params;
    const orderId = parseInt(id, 10);
    if (isNaN(orderId)) {
        return res.status(400).json({ error: 'Invalid order ID format.' });
    }
    try {
        const orderQuery = 'SELECT * FROM orders WHERE order_id = ?';
        const [orderResult] = await db.promise().query(orderQuery, [orderId]);

        if (orderResult.length === 0) {
            return res.status(404).json({ error: `Order with ID ${orderId} not found.` });
        }

        const itemsQuery = `
            SELECT oi.quantity, oi.unit_price, mi.name
            FROM order_items oi
            JOIN menu_items mi ON oi.item_id = mi.item_id
            WHERE oi.order_id = ?;
        `;
        const [itemsResult] = await db.promise().query(itemsQuery, [orderId]);

        const fullOrder = { ...orderResult[0], items: itemsResult };
        res.json(fullOrder);

    } catch (err) {
        console.error(`Error fetching details for order ${orderId}:`, err);
        res.status(500).json({ error: 'Failed to fetch order details' });
    }
});

// Start the customer server
app.listen(CUSTOMER_PORT, () => {
  console.log(`Customer server is running on http://localhost:${CUSTOMER_PORT}`);
});
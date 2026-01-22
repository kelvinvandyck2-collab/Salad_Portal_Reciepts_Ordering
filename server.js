const express = require('express');
const path = require('path');
const db = require('./db');
const session = require('express-session');
const cors = require('cors');
const bcrypt = require('bcrypt');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8080;

// CORS Configuration
const corsOptions = {
  origin: 'http://localhost:8081', // Allow requests from the customer-facing server
  optionsSuccessStatus: 200
};
app.use(cors(corsOptions));

// Middleware
app.use(session({
  secret: process.env.SESSION_SECRET || 'a-very-secret-key', // Use an environment variable for this in production
  resave: false,
  saveUninitialized: true,
  cookie: { 
    secure: false, // Set to true if using HTTPS
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));

// This will parse incoming JSON requests
app.use(express.json());
// This will parse incoming form data
app.use(express.urlencoded({ extended: true }));

// --- Page Routes ---
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});

const checkAuth = (req, res, next) => {
  if (req.session.userId) {
    next();
  } else {
    res.redirect('/');
  }
};

// Protect all routes except the login page and API
app.get('/index.html', checkAuth);

// Serve static files from the root directory (for HTML, etc.)
app.use(express.static(path.join(__dirname)));

app.use('/scripts', express.static(path.join(__dirname, 'node_modules/xlsx/dist')));

// --- API Routes ---

// Route to serve the menu (now fetches from DB)
app.get('/api/menu', async (req, res) => {
  // Set headers to prevent caching
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  try {
    const [rows] = await db.promise().query('SELECT item_id as id, name, price, image_url as image FROM menu_items ORDER BY name ASC');
    res.json(rows);
  } catch (err) {
    console.error('Error fetching menu items:', err);
    res.status(500).json({ error: 'Failed to fetch menu items.' });
  }
});

// A simple test route to check database connection
app.get('/api/test', async (req, res) => {
  try {
    const [rows] = await db.promise().query('SELECT NOW()');
    res.json({ 
      message: 'Database connection successful!',
      time: rows[0].now,
    });
  } catch (err) {
    console.error('Database connection error', err.stack);
    res.status(500).json({ error: 'Failed to connect to the database.' });
  }
});

// POST a new menu item
app.post('/api/menu-items', async (req, res) => {
  const { name, price, image_url } = req.body;
  if (!name || !price) {
    return res.status(400).json({ error: 'Missing product name or price.' });
  }
  try {
    const query = 'INSERT INTO menu_items (name, price, image_url) VALUES (?, ?, ?)';
    const [result] = await db.promise().query(query, [name, price, image_url]);
    res.status(201).json({ id: result.insertId, name, price, image_url });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Menu item with this name already exists.' });
    }
    console.error('Error adding menu item:', err);
    res.status(500).json({ error: 'Failed to add menu item.' });
  }
});

// DELETE a menu item
app.delete('/api/menu-items/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const query = 'DELETE FROM menu_items WHERE item_id = ?';
        const [result] = await db.promise().query(query, [id]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Menu item not found.' });
        }
        res.status(200).json({ message: 'Menu item deleted successfully.' });
    } catch (err) {
        // Check for foreign key constraint violation
        if (err.code === 'ER_ROW_IS_REFERENCED_2') {
            return res.status(409).json({ error: 'Cannot delete this item because it is part of an existing order.' });
        }
        console.error('Error deleting menu item:', err);
        res.status(500).json({ error: 'Failed to delete menu item due to a server error.' });
    }
});

// Serve specific asset/vendor folders first
app.use('/assets', express.static(path.join(__dirname, 'assets')));
app.use('/vendor', express.static(path.join(__dirname, 'vendor')));

// Route to serve the menu-list.html page
app.get('/menu-list.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'menu-list.html'));
});

// --- Functional API Routes ---

// POST /api/login
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'Username and password are required.' });
  }

  try {
    const [users] = await db.promise().query('SELECT * FROM users WHERE username = ?', [username]);
    if (users.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    }

    const user = users[0];
    const passwordMatch = await bcrypt.compare(password, user.password_hash);

    if (passwordMatch) {
      // Passwords match, create session
      req.session.userId = user.user_id;
      req.session.username = user.username;
      req.session.role = user.role;
      res.json({ success: true, message: 'Login successful.' });
    } else {
      // Passwords do not match
      res.status(401).json({ success: false, message: 'Invalid credentials.' });
    }
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'An internal server error occurred.' });
  }
});

// GET current user session
app.get('/api/user-session', (req, res) => {
  if (req.session.userId) {
    res.json({
      loggedIn: true,
      username: req.session.username,
      role: req.session.role
    });
  } else {
    res.status(401).json({ loggedIn: false });
  }
});


// POST a new sale
app.post('/api/sales', async (req, res) => {
  const { items, paymentMethod } = req.body;
  if (!items || items.length === 0) {
    return res.status(400).json({ error: 'Sale must include at least one item.' });
  }
  
  const totalAmount = items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);

  let connection;
  try {
    connection = await db.promise().getConnection();
    await connection.beginTransaction();
    // Insert into sales table
    const saleQuery = 'INSERT INTO sales(total_amount, payment_method) VALUES(?, ?)';
    const [saleResult] = await connection.query(saleQuery, [totalAmount, paymentMethod]);
    const newSaleId = saleResult.insertId;

    // Insert each item into sale_items table
    for (const item of items) {
      const itemQuery = 'INSERT INTO sale_items(sale_id, product_name, quantity, unit_price) VALUES(?, ?, ?, ?)';
      await connection.query(itemQuery, [newSaleId, item.productName, item.quantity, item.unitPrice]);
    }

    await connection.commit();
    res.status(201).json({ message: 'Sale recorded successfully!', saleId: newSaleId });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error('Error recording sale:', err);
    res.status(500).json({ error: 'Failed to record sale.' });
  } finally {
    if (connection) connection.release();
  }
});

// GET combined transaction history (sales and completed orders)
app.get('/api/transaction-history', async (req, res) => {
    try {
        const query = `
            (SELECT
                'sale' as transaction_type,
                s.sale_id as id,
                s.sale_date as date,
                s.total_amount as amount,
                GROUP_CONCAT(si.product_name SEPARATOR ', ') as details,
                'In-person' as customer_name,
                s.payment_method
            FROM sales s
            JOIN sale_items si ON s.sale_id = si.sale_id
            GROUP BY s.sale_id)
            UNION ALL
            (SELECT
                'order' as transaction_type,
                o.order_id as id,
                o.order_date as date,
                o.total_amount as amount,
                GROUP_CONCAT(mi.name SEPARATOR ', ') as details,
                o.customer_name,
                o.payment_method
            FROM orders o
            JOIN order_items oi ON o.order_id = oi.order_id
            JOIN menu_items mi ON oi.item_id = mi.item_id
            WHERE o.order_status = 'delivered'
            GROUP BY o.order_id)
            ORDER BY date DESC;
        `;
        const [transactions] = await db.promise().query(query);
        res.json(transactions);
    } catch (err) {
        console.error('Error fetching transaction history:', err);
        res.status(500).json({ error: 'Failed to fetch transaction history.' });
    }
});

// POST a new expense
app.post('/api/expenses', async (req, res) => {
    const { description, amount, category, date } = req.body;
    if (!description || !amount || !category || !date) {
        return res.status(400).json({ error: 'Missing required expense fields.' });
    }
    try {
        const query = 'INSERT INTO expenses(description, amount, category, expense_date) VALUES(?, ?, ?, ?)';
        const [result] = await db.promise().query(query, [description, amount, category, date]);
        res.status(201).json({ id: result.insertId, description, amount, category, date });
    } catch (err) {
        console.error('Error recording expense:', err);
        res.status(500).json({ error: 'Failed to record expense.' });
    }
});

// GET all expenses
app.get('/api/expenses', async (req, res) => {
    try {
        const query = 'SELECT * FROM expenses ORDER BY expense_date DESC, expense_id DESC';
        const [rows] = await db.promise().query(query);
        res.json(rows);
    } catch (err) {
        console.error('Error fetching expenses:', err);
        res.status(500).json({ error: 'Failed to fetch expenses.' });
    }
});

// --- Order Management API Routes ---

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

// GET /api/orders - Get all orders for the dashboard
app.get('/api/orders', async (req, res) => {
    try {
        const query = `
            SELECT o.order_id, o.customer_name, o.customer_contact, o.total_amount, o.order_status, o.order_date,
                   o.dispatcher_name, o.dispatcher_contact,
                   GROUP_CONCAT(CONCAT(mi.name, ' x', oi.quantity) SEPARATOR ', ') as items
            FROM orders o
            JOIN order_items oi ON o.order_id = oi.order_id
            JOIN menu_items mi ON oi.item_id = mi.item_id
            WHERE o.order_status != 'delivered'
            GROUP BY o.order_id
            ORDER BY o.order_date DESC
        `;
        const [orders] = await db.promise().query(query);
        res.json(orders);
    } catch (err) {
        console.error('Error fetching orders:', err);
        res.status(500).json({ error: 'Failed to fetch orders' });
    }
});

// GET /api/orders/history - Get all completed orders
app.get('/api/orders/history', async (req, res) => {
    try {
        const query = `
            SELECT o.order_id, o.customer_name, o.customer_contact, o.total_amount, o.order_status, o.order_date, 
                   GROUP_CONCAT(CONCAT(mi.name, ' x', oi.quantity) SEPARATOR ', ') as items
            FROM orders o
            JOIN order_items oi ON o.order_id = oi.order_id
            JOIN menu_items mi ON oi.item_id = mi.item_id
            WHERE o.order_status = 'delivered'
            GROUP BY o.order_id
            ORDER BY o.order_date DESC
        `;
        const [orders] = await db.promise().query(query);
        res.json(orders);
    } catch (err) {
        console.error('Error fetching order history:', err);
        res.status(500).json({ error: 'Failed to fetch order history' });
    }
});

// GET /api/orders/:id/status - Get status for a single order (for tracking page)
app.get('/api/orders/:id/status', async (req, res) => {
    const { id } = req.params;
    try {
        const [result] = await db.promise().query('SELECT order_status as status FROM orders WHERE order_id = ?', [id]);
        if (result.length === 0) return res.status(404).json({ error: 'Order not found' });
        res.json(result[0]);
    } catch (err) {
        console.error(`Error fetching status for order ${id}:`, err);
        res.status(500).json({ error: 'Failed to fetch order status' });
    }
});

// PUT /api/orders/:id/status - Update an order's status (from dashboard)
app.put('/api/orders/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status, dispatcherName, dispatcherContact } = req.body;
    const validStatuses = ['received', 'preparing', 'ready', 'delivered'];

    if (!status || !validStatuses.includes(status)) {
        return res.status(400).json({ error: 'Invalid status provided.' });
    }

    if (status === 'ready' && (!dispatcherName || !dispatcherContact)) {
        return res.status(400).json({ error: 'Dispatcher name and contact are required when status is "Ready".' });
    }

    try {
        let query = 'UPDATE orders SET order_status = ?';
        const params = [status];
        if (status === 'ready') {
            query += ', dispatcher_name = ?, dispatcher_contact = ?';
            params.push(dispatcherName, dispatcherContact);
        }
        query += ' WHERE order_id = ?';
        params.push(id);
        await db.promise().query(query, params);
        res.json({ message: 'Order status updated successfully.' });
    } catch (err) {
        console.error(`Error updating status for order ${id}:`, err);
        res.status(500).json({ error: 'Failed to update order status.' });
    }
});

// GET dashboard stats
app.get('/api/dashboard-stats', async (req, res) => {
    try {
        const salesTodayQuery = "SELECT COALESCE(SUM(total_amount), 0) AS total FROM sales WHERE sale_date >= CURRENT_DATE";
        const expensesTodayQuery = "SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE expense_date >= CURRENT_DATE";
        const salesCustomersTodayQuery = "SELECT COUNT(sale_id) AS count FROM sales WHERE sale_date >= CURRENT_DATE";
        const ordersTodayQuery = "SELECT COUNT(order_id) AS count FROM orders WHERE order_date >= CURRENT_DATE";

        const [salesResult, expensesResult, salesCustomersResult, ordersResult] = await Promise.all([
            db.promise().query(salesTodayQuery),
            db.promise().query(expensesTodayQuery),
            db.promise().query(salesCustomersTodayQuery),
            db.promise().query(ordersTodayQuery)
        ]);

        const netProfit = salesResult[0][0].total - expensesResult[0][0].total;

        res.json({
            totalSales: salesResult[0][0].total,
            totalExpenses: expensesResult[0][0].total,
            netProfit: netProfit,
            customerCount: salesCustomersResult[0][0].count,
            orderCount: ordersResult[0][0].count
        });
    } catch (err) {
        console.error('Error fetching dashboard stats:', err);
        res.status(500).json({ error: 'Failed to fetch dashboard stats.' });
    }
});

// GET reports data
app.get('/api/reports', async (req, res) => {
    const { type, range } = req.query;

    let whereClause = '';
    const dateColumn = type === 'sales' ? 's.sale_date' : (type === 'orders' ? 'o.order_date' : 'expense_date');

    switch (range) {
        case 'today':
            whereClause = `WHERE ${dateColumn} >= CURDATE()`;
            break;
        case 'thisweek':
            // Assumes the week starts on Monday
            whereClause = `WHERE ${dateColumn} >= (CURDATE() - INTERVAL (WEEKDAY(CURDATE())) DAY)`;
            break;
        case 'thismonth':
            whereClause = `WHERE ${dateColumn} >= (LAST_DAY(CURDATE()) + INTERVAL 1 DAY - INTERVAL 1 MONTH)`;
            break;
        case 'all':
            whereClause = ''; // No date filter
            break;
        default:
            whereClause = `WHERE ${dateColumn} >= CURDATE()`; // Default to today
    }

    try {
        let query;
        if (type === 'sales') {
            query = `
                SELECT s.sale_id, s.total_amount, s.sale_date, 
                       GROUP_CONCAT(si.product_name SEPARATOR ', ') as items, s.payment_method
                FROM sales s
                JOIN sale_items si ON s.sale_id = si.sale_id
                ${whereClause}
                GROUP BY s.sale_id
                ORDER BY s.sale_date DESC
            `;
        } else if (type === 'orders') {
            query = `
                SELECT o.order_id, o.customer_name, o.customer_contact, o.total_amount, o.order_date,
                       GROUP_CONCAT(mi.name SEPARATOR ', ') as items, o.payment_method
                FROM orders o
                JOIN order_items oi ON o.order_id = oi.order_id
                JOIN menu_items mi ON oi.item_id = mi.item_id
                ${whereClause.replace('s.sale_date', 'o.order_date')}
                GROUP BY o.order_id
                ORDER BY o.order_date DESC
            `;
        } else if (type === 'expenses') {
            query = `
                SELECT expense_id, description, amount, category, expense_date
                FROM expenses
                ${whereClause}
                ORDER BY expense_date DESC
            `;
        } else {
            return res.status(400).json({ error: 'Invalid report type specified.' });
        }

        const [rows] = await db.promise().query(query);
        res.json(rows);
    } catch (err) {
        console.error('Error fetching report data:', err);
        res.status(500).json({ error: 'Failed to fetch report data.' });
    }
});

// GET recent activity for dashboard
app.get('/api/recent-activity', async (req, res) => {
    try {
        const query = `
            (SELECT 'sale' as type, s.sale_id as id, s.total_amount as amount, s.sale_date as date, GROUP_CONCAT(si.product_name) as description
             FROM sales s
             JOIN sale_items si ON s.sale_id = si.sale_id
             GROUP BY s.sale_id
             ORDER BY s.sale_date DESC
             LIMIT 3)
            UNION ALL
            (SELECT 'expense' as type, expense_id as id, amount, expense_date as date, description
             FROM expenses
             ORDER BY expense_date DESC
             LIMIT 3)
            ORDER BY date DESC
            LIMIT 5;
        `;
        const [rows] = await db.promise().query(query);
        res.json(rows);
    } catch (err) {
        console.error('Error fetching recent activity:', err);
        res.status(500).json({ error: 'Failed to fetch recent activity.' });
    }
});

// GET a single sale for receipt
app.get('/api/sales/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const saleQuery = 'SELECT * FROM sales WHERE sale_id = ?';
    const itemsQuery = 'SELECT * FROM sale_items WHERE sale_id = ?';

    const [saleResult] = await db.promise().query(saleQuery, [id]);
    const [itemsResult] = await db.promise().query(itemsQuery, [id]);

    if (saleResult.length === 0) {
      return res.status(404).json({ error: 'Sale not found.' });
    }

    const receiptData = {
      ...saleResult[0],
      items: itemsResult
    };

    res.json(receiptData);
  } catch (err) {
    console.error('Error fetching single sale:', err);
    res.status(500).json({ error: 'Failed to fetch sale details.' });
  }
});

// GET analysis data
app.get('/api/analysis-data', async (req, res) => {
    try {
        const summaryQuery = `
            SELECT
                (SELECT COALESCE(SUM(total_amount), 0) FROM sales) as totalRevenue,
                (SELECT COALESCE(SUM(amount), 0) FROM expenses) as totalExpenses,
                (SELECT COUNT(sale_id) FROM sales) as totalCustomers,
                (SELECT COUNT(order_id) FROM orders) as totalOrders;
        `;

        const salesByMonthQuery = `
            SELECT 
                DATE_FORMAT(sale_date, '%Y-%m') as month,
                COALESCE(SUM(total_amount), 0) as totalSales
            FROM sales
            GROUP BY month
            ORDER BY month ASC;
        `;

        const ordersByMonthQuery = `
            SELECT
                DATE_FORMAT(order_date, '%Y-%m') as month,
                COUNT(order_id) as totalOrders
            FROM orders
            GROUP BY month
            ORDER BY month ASC;
        `;

        const customersByMonthQuery = `
            SELECT 
                DATE_FORMAT(sale_date, '%Y-%m') as month,
                COUNT(sale_id) as totalCustomers
            FROM sales
            GROUP BY month
            ORDER BY month ASC;
        `;

        const expensesByMonthQuery = `
            SELECT 
                DATE_FORMAT(expense_date, '%Y-%m') as month,
                COALESCE(SUM(amount), 0) as totalExpenses
            FROM expenses
            GROUP BY month
            ORDER BY month ASC;
        `;

        const expenseBreakdownQuery = `
            SELECT category, COALESCE(SUM(amount), 0) as total
            FROM expenses
            GROUP BY category
            ORDER BY total DESC;
        `;

        const [summaryResult] = await db.promise().query(summaryQuery);
        const [salesByMonth] = await db.promise().query(salesByMonthQuery);
        const [customersByMonth] = await db.promise().query(customersByMonthQuery);
        const [ordersByMonth] = await db.promise().query(ordersByMonthQuery);
        const [expensesByMonth] = await db.promise().query(expensesByMonthQuery);
        const [expenseBreakdown] = await db.promise().query(expenseBreakdownQuery);

        const summary = summaryResult[0];
        summary.netProfit = summary.totalRevenue - summary.totalExpenses;

        // Combine sales and expenses by month for the line chart
        const performanceData = {};
        const processData = (data, key, valueField) => {
            data.forEach(row => {
                if (!performanceData[row.month]) performanceData[row.month] = { sales: 0, expenses: 0, customers: 0, orders: 0 };
                performanceData[row.month][key] = parseFloat(row[valueField]);
            });
        };

        processData(salesByMonth, 'sales', 'totalSales');
        processData(expensesByMonth, 'expenses', 'totalExpenses');
        processData(customersByMonth, 'customers', 'totalCustomers');
        processData(ordersByMonth, 'orders', 'totalOrders');

        const sortedMonths = Object.keys(performanceData).sort();        
        const numberOfMonths = sortedMonths.length > 0 ? sortedMonths.length : 1;
        summary.averageMonthlyCustomers = summary.totalCustomers / numberOfMonths;

        const performance = {
            labels: sortedMonths,
            sales: sortedMonths.map(month => performanceData[month].sales),
            customers: sortedMonths.map(month => performanceData[month].customers),
            orders: sortedMonths.map(month => performanceData[month].orders),
            expenses: sortedMonths.map(month => performanceData[month].expenses),
        };

        res.json({ summary, performance, expenseBreakdown });

    } catch (err) {
        console.error('Error fetching analysis data:', err);
        res.status(500).json({ error: 'Failed to fetch analysis data.' });
    }
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
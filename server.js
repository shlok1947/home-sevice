const { Kafka } = require('kafkajs');
const fs = require('fs');
const express = require('express');

const mysql = require('mysql2/promise');
const cors = require('cors');
const Razorpay = require('razorpay');
const crypto = require('crypto');
require('dotenv').config();

const app = express();
// Kafka connection
const kafka = new Kafka({
    clientId: 'home-service',
    brokers: process.env.KAFKA_BROKERS.split(','),
    ssl: {
        ca: [fs.readFileSync('./aiven-ca.pem', 'utf-8')],
    },
    sasl: {
        mechanism: 'plain',
        username: process.env.KAFKA_USERNAME,
        password: process.env.KAFKA_PASSWORD,
    },
});



const producer = kafka.producer();

async function connectKafka() {
    try {
        await producer.connect();
        console.log('Kafka connected successfully!');
    } catch (error) {
        console.error('Kafka connection failed:', error.message);
    }
}
const PORT = Number(process.env.PORT) || 3000;

// Security: keep secrets in environment variables, never in source code.
const requiredEnv = [
    'DB_HOST', 'DB_USER', 'DB_PASS', 'DB_NAME',
    'RZP_KEY_ID', 'RZP_KEY_SECRET'
];

for (const key of requiredEnv) {
    if (!process.env[key]) {
        console.error(`Missing environment variable: ${key}`);
        process.exit(1);
    }
}

app.disable('x-powered-by');

// Same-origin is enough when frontend is served by this Express server.
// If you later host frontend separately, set FRONTEND_URL in .env.
if (process.env.FRONTEND_URL) {
    app.use(cors({ origin: process.env.FRONTEND_URL }));
}
app.use(express.json({ limit: '10kb' }));
app.use(express.static('public'));

const razorpay = new Razorpay({
    key_id: process.env.RZP_KEY_ID,
    key_secret: process.env.RZP_KEY_SECRET,
});

const db = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME,
     ssl: {
        rejectUnauthorized: false
    },
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
});
 
// Public Razorpay key only. Never send RZP_KEY_SECRET to the browser.
app.get('/api/config', (req, res) => {
    res.json({ razorpayKeyId: process.env.RZP_KEY_ID });
});

// 1. Search API
app.get('/api/search', async (req, res) => {
    const city = String(req.query.city || '').trim();
    const service = String(req.query.service || '').trim();

    if (!city || !service || city.length > 100 || service.length > 100) {
        return res.status(400).json({ message: 'Invalid city or service.' });
    }

    try {
        const [results] = await db.execute(
            'SELECT id, name, service_type, experience, city, price_to_unlock FROM workers WHERE city = ? AND service_type = ?',
            [city, service]
        );
        res.json(results);
    } catch (err) {
        console.error('Search error:', err.message);
        res.status(500).json({ message: 'Internal server error.' });
    }
});

// 2. Register API
app.post('/api/register', async (req, res) => {
    const { name, service, exp, city, phone } = req.body || {};

    if (!name || !service || !city || !phone || exp === undefined) {
        return res.status(400).json({ message: 'All fields are required.' });
    }

    const cleanName = String(name).trim();
    const cleanService = String(service).trim();
    const cleanCity = String(city).trim();
    const cleanPhone = String(phone).trim();
    const experience = Number(exp);

    if (
        !cleanName || cleanName.length > 100 ||
        !cleanService || cleanService.length > 100 ||
        !cleanCity || cleanCity.length > 100 ||
        !/^[0-9+\- ()]{7,20}$/.test(cleanPhone) ||
        !Number.isInteger(experience) || experience < 0 || experience > 80
    ) {
        return res.status(400).json({ message: 'Invalid registration data.' });
    }

    try {
        await db.execute(
            'INSERT INTO workers (name, service_type, experience, city, phone_number) VALUES (?, ?, ?, ?, ?)',
            [cleanName, cleanService, experience, cleanCity, cleanPhone]
        );
        res.status(201).json({ message: 'Registration Successful!' });
    } catch (err) {
        console.error('Registration error:', err.message);
        res.status(500).json({ message: 'Internal server error.' });
    }
});

// 3. Create Razorpay order
app.post('/api/create-order', async (req, res) => {
    const amount = Number(req.body?.amount);

    // Never trust price sent by browser. Fetch the real price from DB using workerId.
    const workerId = Number(req.body?.workerId);
    if (!Number.isInteger(workerId) || workerId <= 0) {
        return res.status(400).json({ message: 'Invalid worker.' });
    }

    try {
        const [workers] = await db.execute(
            'SELECT price_to_unlock FROM workers WHERE id = ?',
            [workerId]
        );

        if (workers.length === 0) {
            return res.status(404).json({ message: 'Worker not found.' });
        }

        const dbPrice = Number(workers[0].price_to_unlock);
        if (!Number.isFinite(dbPrice) || dbPrice <= 0 || dbPrice > 100000) {
            return res.status(400).json({ message: 'Invalid worker price.' });
        }

        // If frontend sends a price, it must match the DB price exactly.
        if (Number.isFinite(amount) && amount !== dbPrice) {
            return res.status(400).json({ message: 'Price mismatch.' });
        }

        const order = await razorpay.orders.create({
            amount: Math.round(dbPrice * 100),
            currency: 'INR',
            receipt: `worker_${workerId}_${Date.now()}`,
        });

        res.json(order);
    } catch (err) {
        console.error('Create order error:', err.message);
        res.status(500).json({ message: 'Unable to create payment order.' });
    }
});

// 4. Verify payment & unlock number
app.post('/api/verify-payment', async (req, res) => {
    const {
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        workerId,
    } = req.body || {};

    const id = Number(workerId);
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ status: 'fail', message: 'Invalid payment data.' });
    }

    const sign = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSign = crypto
        .createHmac('sha256', process.env.RZP_KEY_SECRET)
        .update(sign)
        .digest('hex');

    const providedSignature = Buffer.from(String(razorpay_signature), 'utf8');
    const expectedSignature = Buffer.from(expectedSign, 'utf8');
    const validSignature =
        providedSignature.length === expectedSignature.length &&
        crypto.timingSafeEqual(providedSignature, expectedSignature);

    if (!validSignature) {
        return res.status(400).json({ status: 'fail', message: 'Invalid payment.' });
    }

    try {
        const [result] = await db.execute(
            'SELECT phone_number FROM workers WHERE id = ?',
            [id]
        );

        if (result.length === 0) {
            return res.status(404).json({ status: 'fail', message: 'Worker not found.' });
        }

        res.json({ status: 'success', phone: result[0].phone_number });
    } catch (err) {
        console.error('Payment verification DB error:', err.message);
        res.status(500).json({ status: 'error', message: 'Internal server error.' });
    }
});

// Generic error handler: don't expose stack traces or DB details to users.
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err.message);
    res.status(500).json({ message: 'Internal server error.' });
});
 

app.get("/api/workers", async (req, res) => {
    try {
        const [rows] = await db.query("SELECT * FROM workers");
        res.json(rows);
    } catch (error) {
        console.error("Database error:", error);
        res.status(500).json({ error: "Database error" });
    }
});


async function startServer() {
    await connectKafka();

    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
}

startServer();
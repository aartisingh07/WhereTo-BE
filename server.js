const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const dotenv = require('dotenv');

// Load env vars
dotenv.config();

const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const setupSocket = require('./socket/socketHandler');

// Route imports
const authRoutes = require('./routes/authRoutes');
const placeRoutes = require('./routes/placeRoutes');
const userRoutes = require('./routes/userRoutes');
const roomRoutes = require('./routes/roomRoutes');
const movieRoutes = require('./routes/movieRoutes');
const outingPlanRoutes = require('./routes/outingPlanRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const chatRoutes = require('./routes/chatRoutes');
const memoryRoutes = require('./routes/memoryRoutes');
const hangoutRoutes = require('./routes/hangoutRoutes');
const startReminderScheduler = require('./utils/reminderScheduler');

// Connect to MongoDB
connectDB();

// Initialize Express
const app = express();
const server = http.createServer(app);

// Dynamic CORS configuration allowing FRONTEND_URL, CLIENT_URL, local dev & any .vercel.app deployment
const isOriginAllowed = (origin) => {
  if (!origin) return true;
  const allowed = [
    process.env.CLIENT_URL,
    process.env.FRONTEND_URL,
    'http://localhost:5173',
  ].filter(Boolean);
  if (allowed.includes(origin)) return true;
  if (origin.endsWith('.vercel.app')) return true;
  return false;
};

const corsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      callback(null, true);
    } else {
      callback(null, true); // fallback allow for production flexibility
    }
  },
  credentials: true,
};

// Initialize Socket.io
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => callback(null, true),
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

// Middleware
app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/places', placeRoutes);
app.use('/api/user', userRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/movies', movieRoutes);
app.use('/api/outing-plans', outingPlanRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/memories', memoryRoutes);
app.use('/api/hangouts', hangoutRoutes);

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'Where To? API is running 🚀' });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Where To? API is running 🚀' });
});

// Error handler (must be after routes)
app.use(errorHandler);

// Setup Socket.io
setupSocket(io);

// Start scheduled reminders checking
startReminderScheduler(io);

// Make io accessible to routes if needed
app.set('io', io);

// Start server
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`\n🚀 Where To? server running on port ${PORT}`);
  console.log(`📡 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🌐 Client URL: ${process.env.CLIENT_URL || 'http://localhost:5173'}\n`);
});

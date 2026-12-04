const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: [true, 'Username is required'],
    unique: true,
    trim: true,
    minlength: [3, 'Username must be at least 3 characters'],
    maxlength: [20, 'Username cannot exceed 20 characters'],
  },
  name: {
    type: String,
    trim: true,
    default: '',
  },
  lastUsernameChange: {
    type: Date,
    default: null,
  },
  bio: {
    type: String,
    trim: true,
    default: '',
  },
  location: {
    type: String,
    trim: true,
    maxlength: 100,
    default: '',
  },
  isLocationPublic: {
    type: Boolean,
    default: true,
  },
  socialLinks: {
    instagram: { type: String, trim: true, maxlength: 200, default: '' },
    github: { type: String, trim: true, maxlength: 200, default: '' },
    linkedin: { type: String, trim: true, maxlength: 200, default: '' },
    twitter: { type: String, trim: true, maxlength: 200, default: '' },
    website: { type: String, trim: true, maxlength: 200, default: '' },
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email'],
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    minlength: [6, 'Password must be at least 6 characters'],
    select: false, // Don't include password in queries by default
  },
  avatar: {
    type: String,
    default: '',
  },
  googleId: {
    type: String,
    unique: true,
    sparse: true,
  },
  githubId: {
    type: String,
    unique: true,
    sparse: true,
  },
  savedPlaces: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SavedPlace',
  }],
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare entered password with hashed password
userSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);

const mongoose = require('mongoose');

const outingPlanSchema = new mongoose.Schema({
  roomId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    default: null,
  },
  roomName: {
    type: String,
    default: '',
  },
  placeName: {
    type: String,
    required: true,
    trim: true,
  },
  address: {
    type: String,
    default: '',
  },
  lat: { type: Number, default: null },
  lng: { type: Number, default: null },
  mapsLink: { type: String, default: '' },
  notes: { type: String, trim: true, maxlength: 300, default: '' },
  dateTime: {
    type: Date,
    required: true,
  },
  remindAt: {
    type: Date,
    default: null,
  },
  creator: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  members: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    }
  ],
  reminderSent: {
    type: Boolean,
    default: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  }
});

module.exports = mongoose.model('OutingPlan', outingPlanSchema);

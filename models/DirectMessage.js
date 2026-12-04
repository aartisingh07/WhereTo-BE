const mongoose = require('mongoose');

const directMessageSchema = new mongoose.Schema({
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  receiver: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  content: {
    type: String,
    default: '',
    maxlength: 1000,
  },
  location: {
    name: { type: String, trim: true, maxlength: 200, default: '' },
    address: { type: String, trim: true, maxlength: 300, default: '' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    mapsUrl: { type: String, trim: true, maxlength: 500, default: '' },
  },
  sharedPlan: {
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'OutingPlan', default: null },
    placeName: { type: String, trim: true, maxlength: 200, default: '' },
    address: { type: String, trim: true, maxlength: 300, default: '' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    mapsUrl: { type: String, trim: true, maxlength: 500, default: '' },
    dateTime: { type: Date, default: null },
    remindAt: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 300, default: '' },
    taggedUsers: [
      {
        _id: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        username: { type: String, default: '' },
      },
    ],
  },
  isRead: {
    type: Boolean,
    default: false,
  },
  isEdited: {
    type: Boolean,
    default: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('DirectMessage', directMessageSchema);

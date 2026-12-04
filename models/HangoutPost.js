const mongoose = require('mongoose');

const hangoutPostSchema = new mongoose.Schema({
  author: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  groupType: {
    type: String,
    enum: ['duo', 'group'],
    required: true,
    default: 'duo',
  },
  maxPeople: {
    type: Number,
    default: 2,
    min: 2,
    max: 50,
  },
  postMode: {
    type: String,
    enum: ['planned', 'open'],
    required: true,
    default: 'open',
  },
  title: {
    type: String,
    trim: true,
    maxlength: 100,
    default: '',
  },
  place: {
    type: String,
    trim: true,
    maxlength: 150,
    default: '',
  },
  dateTime: {
    type: Date,
    default: null,
  },
  details: {
    type: String,
    trim: true,
    maxlength: 500,
    default: '',
  },
  acceptedBy: [
    {
      user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
      message: {
        type: String,
        trim: true,
        maxlength: 300,
        default: '',
      },
      acceptedAt: {
        type: Date,
        default: Date.now,
      },
    },
  ],
  status: {
    type: String,
    enum: ['open', 'filled', 'closed'],
    default: 'open',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('HangoutPost', hangoutPostSchema);

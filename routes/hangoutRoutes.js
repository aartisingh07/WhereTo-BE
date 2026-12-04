const express = require('express');
const {
  getHangoutPosts,
  createHangoutPost,
  acceptHangoutPost,
  updateHangoutStatus,
  deleteHangoutPost,
} = require('../controllers/hangoutController');
const { protect, optionalAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', optionalAuth, getHangoutPosts);
router.post('/', protect, createHangoutPost);
router.post('/:id/accept', protect, acceptHangoutPost);
router.patch('/:id/status', protect, updateHangoutStatus);
router.delete('/:id', protect, deleteHangoutPost);

module.exports = router;

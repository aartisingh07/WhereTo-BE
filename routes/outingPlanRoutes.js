const express = require('express');
const router = express.Router();
const {
  createPlan,
  getMyPlans,
  getPlansWithUser,
  getPlanForRoom,
  sharePlanInDM,
  joinSharedPlan,
  deletePlan,
} = require('../controllers/outingPlanController');
const { protect } = require('../middleware/authMiddleware');

router.post('/create', protect, createPlan);
router.get('/my-plans', protect, getMyPlans);
router.get('/with-user/:otherUserId', protect, getPlansWithUser);
router.get('/room/:roomId', protect, getPlanForRoom);
router.post('/:id/share-dm', protect, sharePlanInDM);
router.post('/join-shared/:planId', protect, joinSharedPlan);
router.delete('/:id', protect, deletePlan);

module.exports = router;


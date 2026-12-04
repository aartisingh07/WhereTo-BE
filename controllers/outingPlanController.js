const Room = require('../models/Room');
const OutingPlan = require('../models/OutingPlan');
const ChatRequest = require('../models/ChatRequest');
const DirectMessage = require('../models/DirectMessage');
const Notification = require('../models/Notification');

const populatePlan = (query) =>
  query
    .populate('creator', 'username name avatar')
    .populate('members', 'username name avatar');

const emitPlanUpdates = (io, memberIds = []) => {
  if (!io) return;
  const uniqueIds = Array.from(new Set(memberIds.map((id) => (id._id || id).toString())));
  uniqueIds.forEach((uid) => {
    io.emit(`outing-plan-updated-${uid}`);
  });
};

const createPlan = async (req, res, next) => {
  try {
    const {
      roomId,
      placeName,
      address,
      lat,
      lng,
      mapsLink,
      dateTime,
      remindAt,
      notes,
      friendIds = [],
    } = req.body;

    if (!placeName || !placeName.trim() || !dateTime) {
      return res.status(400).json({ message: 'Plan place/title and date/time are required' });
    }

    const parsedDate = new Date(dateTime);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ message: 'Invalid date/time provided' });
    }

    let parsedRemindAt = null;
    if (remindAt) {
      const rDate = new Date(remindAt);
      if (Number.isNaN(rDate.getTime())) {
        return res.status(400).json({ message: 'Invalid reminder date/time provided' });
      }
      parsedRemindAt = rDate;
    }

    const latNum = lat != null && lat !== '' ? Number(lat) : null;
    const lngNum = lng != null && lng !== '' ? Number(lng) : null;
    const hasCoords = Number.isFinite(latNum) && Number.isFinite(lngNum);
    const resolvedMapsLink = (mapsLink || '').trim() || (
      hasCoords
        ? `https://www.google.com/maps/dir/?api=1&destination=${latNum},${lngNum}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((address || placeName).trim())}`
    );

    const io = req.app.get('io');

    if (roomId) {
      const room = await Room.findById(roomId);
      if (!room) {
        return res.status(404).json({ message: 'Room not found' });
      }

      if (room.host.toString() !== req.user.id) {
        return res.status(403).json({ message: 'Only the host can schedule the outing plan' });
      }

      // Ensure all member IDs (including host and creator) are unique ObjectIds/strings
      const memberIds = Array.from(
        new Set([
          req.user.id,
          room.host.toString(),
          ...(room.members || []).map((m) => (m._id || m).toString()),
        ])
      );

      const created = await OutingPlan.create({
        roomId,
        roomName: room.name || `${req.user.username}'s Room`,
        placeName: placeName.trim(),
        address: (address || '').trim(),
        lat: hasCoords ? latNum : null,
        lng: hasCoords ? lngNum : null,
        mapsLink: resolvedMapsLink,
        notes: (notes || '').trim(),
        dateTime: parsedDate,
        remindAt: parsedRemindAt,
        creator: req.user.id,
        members: memberIds,
      });

      const populated = await populatePlan(OutingPlan.findById(created._id));
      emitPlanUpdates(io, memberIds);
      return res.status(201).json(populated);
    }

    // Standalone dashboard / DM plan reminder (no room required)
    const cleanFriendIds = Array.isArray(friendIds)
      ? friendIds.filter((id) => typeof id === 'string' && id.trim())
      : [];

    const memberIds = Array.from(new Set([req.user.id, ...cleanFriendIds]));

    const created = await OutingPlan.create({
      roomId: null,
      roomName: 'Personal Plan',
      placeName: placeName.trim(),
      address: (address || '').trim(),
      lat: hasCoords ? latNum : null,
      lng: hasCoords ? lngNum : null,
      mapsLink: resolvedMapsLink,
      notes: (notes || '').trim(),
      dateTime: parsedDate,
      remindAt: parsedRemindAt || parsedDate,
      creator: req.user.id,
      members: memberIds,
    });

    const populated = await populatePlan(OutingPlan.findById(created._id));
    emitPlanUpdates(io, memberIds);
    res.status(201).json(populated);
  } catch (error) {
    next(error);
  }
};

const getMyPlans = async (req, res, next) => {
  try {
    // Show future plans and plans that started within the last 6 hours
    const bufferTime = new Date(Date.now() - 6 * 60 * 60 * 1000);

    const plans = await populatePlan(
      OutingPlan.find({
        $or: [
          { creator: req.user.id },
          { members: req.user.id }
        ],
        dateTime: { $gte: bufferTime },
      }).sort({ dateTime: 1 })
    );

    res.json(plans);
  } catch (error) {
    next(error);
  }
};

const getPlansWithUser = async (req, res, next) => {
  try {
    const { otherUserId } = req.params;
    const now = new Date();

    const plans = await populatePlan(
      OutingPlan.find({
        $and: [
          { $or: [{ creator: req.user.id }, { members: req.user.id }] },
          { $or: [{ creator: otherUserId }, { members: otherUserId }] },
        ],
        dateTime: { $gt: now },
      }).sort({ dateTime: 1 })
    );

    res.json(plans);
  } catch (error) {
    next(error);
  }
};

const getPlanForRoom = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const bufferTime = new Date(Date.now() - 6 * 60 * 60 * 1000);

    const plan = await populatePlan(
      OutingPlan.findOne({
        roomId,
        $or: [
          { creator: req.user.id },
          { members: req.user.id }
        ],
        dateTime: { $gte: bufferTime },
      }).sort({ dateTime: 1 })
    );

    res.json(plan);
  } catch (error) {
    next(error);
  }
};

// @desc    Share an outing plan notification into DM(s) with connected users
// @route   POST /api/outing-plans/:id/share-dm
// @access  Private
const sharePlanInDM = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { recipientIds = [] } = req.body;

    if (!Array.isArray(recipientIds) || recipientIds.length === 0) {
      return res.status(400).json({ message: 'Please select at least one friend to share with' });
    }

    const plan = await populatePlan(OutingPlan.findById(id));
    if (!plan) {
      return res.status(404).json({ message: 'Outing plan not found' });
    }

    const isParticipant =
      (plan.creator?._id || plan.creator).toString() === req.user.id ||
      (plan.members || []).some((m) => (m._id || m).toString() === req.user.id);

    if (!isParticipant) {
      return res.status(403).json({ message: 'Not authorized to share this plan' });
    }

    const uniqueRecipients = Array.from(
      new Set(recipientIds.filter((rid) => typeof rid === 'string' && rid.trim() && rid !== req.user.id))
    );

    const io = req.app.get('io');
    const sharedWith = [];
    const skipped = [];

    const taggedUsers = (plan.members || []).map((m) => ({
      _id: m._id || m,
      username: m.username || '',
    }));

    const formattedWhen = new Date(plan.dateTime).toLocaleString([], {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    for (const recipientId of uniqueRecipients) {
      const connection = await ChatRequest.findOne({
        status: 'accepted',
        $or: [
          { sender: req.user.id, receiver: recipientId },
          { sender: recipientId, receiver: req.user.id },
        ],
      });

      if (!connection) {
        skipped.push(recipientId);
        continue;
      }

      const dm = await DirectMessage.create({
        sender: req.user.id,
        receiver: recipientId,
        content: `📅 Shared a hangout plan: "${plan.placeName}" on ${formattedWhen}`,
        sharedPlan: {
          planId: plan._id,
          placeName: plan.placeName,
          address: plan.address || '',
          lat: plan.lat ?? null,
          lng: plan.lng ?? null,
          mapsUrl: plan.mapsLink || '',
          dateTime: plan.dateTime,
          remindAt: plan.remindAt || plan.dateTime,
          notes: plan.notes || '',
          taggedUsers,
        },
      });

      if (io) {
        const payload = {
          _id: dm._id,
          sender: dm.sender,
          senderUsername: req.user.username,
          receiver: dm.receiver,
          content: dm.content,
          location: dm.location,
          sharedPlan: dm.sharedPlan,
          isRead: dm.isRead,
          createdAt: dm.createdAt,
        };
        io.emit(`direct-message-${recipientId}`, payload);
        io.emit(`direct-message-${req.user.id}`, payload);
        io.emit(`unread-count-updated-${recipientId}`);
      }

      sharedWith.push(recipientId);
    }

    if (sharedWith.length === 0) {
      return res.status(400).json({ message: 'None of the selected users are connected in DMs yet' });
    }

    res.json({
      message: `Plan notification shared in DM with ${sharedWith.length} friend${sharedWith.length > 1 ? 's' : ''}`,
      sharedWith,
      skipped,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Accept/set a shared plan notification from DM onto current user's dashboard
// @route   POST /api/outing-plans/join-shared/:planId
// @access  Private
const joinSharedPlan = async (req, res, next) => {
  try {
    const { planId } = req.params;
    let plan = await OutingPlan.findById(planId);

    if (plan) {
      const alreadyMember = (plan.members || []).some((m) => m.toString() === req.user.id);
      if (!alreadyMember) {
        plan.members.push(req.user.id);
        await plan.save();
      }
      const populated = await populatePlan(OutingPlan.findById(plan._id));
      emitPlanUpdates(ioSafe(req), populated.members);
      return res.json(populated);
    }

    // Fallback if original plan was deleted — create from payload if provided
    const { placeName, address, lat, lng, mapsUrl, dateTime, remindAt, notes } = req.body || {};
    if (!placeName || !dateTime) {
      return res.status(404).json({ message: 'Shared plan no longer exists' });
    }

    const created = await OutingPlan.create({
      roomId: null,
      roomName: 'Personal Plan',
      placeName: placeName.trim(),
      address: (address || '').trim(),
      lat: lat ?? null,
      lng: lng ?? null,
      mapsLink: mapsUrl || '',
      notes: (notes || '').trim(),
      dateTime: new Date(dateTime),
      remindAt: remindAt ? new Date(remindAt) : new Date(dateTime),
      creator: req.user.id,
      members: [req.user.id],
    });

    const populated = await populatePlan(OutingPlan.findById(created._id));
    emitPlanUpdates(ioSafe(req), [req.user.id]);
    res.status(201).json(populated);
  } catch (error) {
    next(error);
  }
};

const ioSafe = (req) => req.app.get('io');

const deletePlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const plan = await OutingPlan.findById(id);
    if (!plan) {
      return res.status(404).json({ message: 'Outing plan not found' });
    }

    if (plan.creator.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Only the creator of the outing plan can cancel it' });
    }

    await OutingPlan.findByIdAndDelete(id);

    const otherMembers = plan.members.filter(
      (memberId) => memberId.toString() !== req.user.id
    );

    const io = req.app.get('io');

    if (otherMembers.length > 0) {
      const notifications = otherMembers.map((memberId) => ({
        user: memberId,
        title: '🚨 Outing Plan Cancelled',
        message: `${req.user.username} has cancelled the outing plan for "${plan.placeName}" scheduled on ${new Date(plan.dateTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`,
        type: 'info',
      }));

      const savedNotifs = await Notification.insertMany(notifications);

      if (io) {
        savedNotifs.forEach((notif) => {
          io.emit(`notification-${notif.user.toString()}`, {
            _id: notif._id,
            user: notif.user,
            title: notif.title,
            message: notif.message,
            type: notif.type,
            isRead: notif.isRead,
            createdAt: notif.createdAt,
          });
        });
      }
    }

    if (io && plan.roomId) {
      io.to(plan.roomId.toString()).emit('outing-plan-cancelled');
    }
    emitPlanUpdates(io, plan.members);

    res.json({ message: 'Outing plan cancelled successfully' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createPlan,
  getMyPlans,
  getPlansWithUser,
  getPlanForRoom,
  sharePlanInDM,
  joinSharedPlan,
  deletePlan,
};


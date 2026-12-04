const HangoutPost = require('../models/HangoutPost');
const Notification = require('../models/Notification');

const populatePost = (query) =>
  query
    .populate('author', 'username name avatar')
    .populate('acceptedBy.user', 'username name avatar');

// @desc    Get open hangout posts (with optional filters)
// @route   GET /api/hangouts
// @access  Public (optionalAuth)
const getHangoutPosts = async (req, res, next) => {
  try {
    const { groupType, postMode, status, mine } = req.query;
    const filter = {};

    if (groupType && ['duo', 'group'].includes(groupType)) {
      filter.groupType = groupType;
    }
    if (postMode && ['planned', 'open'].includes(postMode)) {
      filter.postMode = postMode;
    }
    if (mine === 'true' && req.user) {
      filter.author = req.user.id;
    } else if (status && ['open', 'filled', 'closed'].includes(status)) {
      filter.status = status;
    } else if (status !== 'all') {
      filter.status = { $in: ['open', 'filled'] };
    }

    const posts = await populatePost(
      HangoutPost.find(filter).sort({ createdAt: -1 })
    );

    res.json(posts);
  } catch (error) {
    next(error);
  }
};

// @desc    Create a new open hangout request post
// @route   POST /api/hangouts
// @access  Private
const createHangoutPost = async (req, res, next) => {
  try {
    const { groupType, maxPeople, postMode, title, place, dateTime, details } = req.body;

    if (!['duo', 'group'].includes(groupType)) {
      return res.status(400).json({ message: 'Please choose either 2 people (duo) or more than 2 people (group)' });
    }

    if (!['planned', 'open'].includes(postMode)) {
      return res.status(400).json({ message: 'Invalid hangout post mode' });
    }

    const cleanPlace = (place || '').trim();
    const cleanDetails = (details || '').trim();
    const cleanTitle = (title || '').trim();

    if (postMode === 'planned' && !cleanPlace && !dateTime && !cleanDetails) {
      return res.status(400).json({ message: 'Please provide a place, time, or plan details' });
    }

    let parsedDate = null;
    if (dateTime) {
      const dt = new Date(dateTime);
      if (Number.isNaN(dt.getTime())) {
        return res.status(400).json({ message: 'Invalid date/time provided' });
      }
      parsedDate = dt;
    }

    let resolvedMaxPeople = 2;
    if (groupType === 'group') {
      const parsedMax = Number(maxPeople);
      resolvedMaxPeople = Number.isFinite(parsedMax) && parsedMax >= 3
        ? Math.min(50, Math.floor(parsedMax))
        : 10;
    }

    const created = await HangoutPost.create({
      author: req.user.id,
      groupType,
      maxPeople: resolvedMaxPeople,
      postMode,
      title: cleanTitle || (postMode === 'open' ? 'Looking to hang out!' : ''),
      place: cleanPlace,
      dateTime: parsedDate,
      details: cleanDetails,
      status: 'open',
    });

    const populated = await populatePost(HangoutPost.findById(created._id));

    const io = req.app.get('io');
    if (io) {
      io.emit('hangout-created', populated);
    }

    res.status(201).json(populated);
  } catch (error) {
    next(error);
  }
};

// @desc    Accept a hangout invitation (does NOT auto-create/accept ChatRequest)
// @route   POST /api/hangouts/:id/accept
// @access  Private
const acceptHangoutPost = async (req, res, next) => {
  try {
    const { message } = req.body || {};
    const post = await HangoutPost.findById(req.params.id);

    if (!post) {
      return res.status(404).json({ message: 'Hangout post not found' });
    }

    const authorId = post.author.toString();
    const accepterId = req.user.id;

    if (authorId === accepterId) {
      return res.status(400).json({ message: 'You cannot accept your own hangout post' });
    }

    const alreadyAccepted = post.acceptedBy.some(
      (entry) => entry.user.toString() === accepterId
    );

    if (post.status !== 'open' && !alreadyAccepted) {
      return res.status(400).json({ message: `This hangout is already ${post.status}` });
    }

    const cleanNote = (message || '').trim();

    if (!alreadyAccepted) {
      post.acceptedBy.push({
        user: accepterId,
        message: cleanNote,
      });

      // Mark as filled once total participants (author + accepted) reach maxPeople
      if (1 + post.acceptedBy.length >= post.maxPeople) {
        post.status = 'filled';
      }

      await post.save();

      const notif = await Notification.create({
        user: authorId,
        title: '🎉 Hangout Invite Accepted',
        message: `${req.user.username} accepted your hangout invite! Send or accept a chat request to discuss in DMs.`,
        type: 'info',
      });

      const io = req.app.get('io');
      if (io) {
        io.emit(`notification-${authorId}`, notif);
      }
    }

    const populated = await populatePost(HangoutPost.findById(post._id));
    const io = req.app.get('io');
    if (io) {
      io.emit('hangout-updated', populated);
    }

    res.json({
      post: populated,
      chatUserId: authorId,
      alreadyAccepted,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Close or reopen a hangout post (author only)
// @route   PATCH /api/hangouts/:id/status
// @access  Private
const updateHangoutStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['open', 'closed'].includes(status)) {
      return res.status(400).json({ message: 'Status must be open or closed' });
    }

    const post = await HangoutPost.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ message: 'Hangout post not found' });
    }

    if (post.author.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Only the post creator can update its status' });
    }

    post.status = status;
    await post.save();

    const populated = await populatePost(HangoutPost.findById(post._id));
    const io = req.app.get('io');
    if (io) {
      io.emit('hangout-updated', populated);
    }

    res.json(populated);
  } catch (error) {
    next(error);
  }
};

// @desc    Delete a hangout post (author only)
// @route   DELETE /api/hangouts/:id
// @access  Private
const deleteHangoutPost = async (req, res, next) => {
  try {
    const post = await HangoutPost.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ message: 'Hangout post not found' });
    }

    if (post.author.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Only the post creator can delete it' });
    }

    await post.deleteOne();

    const io = req.app.get('io');
    if (io) {
      io.emit('hangout-deleted', { id: req.params.id });
    }

    res.json({ message: 'Hangout post deleted', id: req.params.id });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getHangoutPosts,
  createHangoutPost,
  acceptHangoutPost,
  updateHangoutStatus,
  deleteHangoutPost,
};

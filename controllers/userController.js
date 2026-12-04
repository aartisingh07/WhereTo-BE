const cloudinary = require('cloudinary').v2;
const SavedPlace = require('../models/SavedPlace');
const User = require('../models/User');
const EmailOTP = require('../models/EmailOTP');
const Room = require('../models/Room');
const Notification = require('../models/Notification');
const OutingPlan = require('../models/OutingPlan');
const Message = require('../models/Message');
const Memory = require('../models/Memory');
const DirectMessage = require('../models/DirectMessage');
const ChatRequest = require('../models/ChatRequest');
const HangoutPost = require('../models/HangoutPost');
const sendEmail = require('../utils/sendEmail');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// @desc    Save a place to user's profile
// @route   POST /api/user/places/save
// @access  Private
const savePlace = async (req, res, next) => {
  try {
    const { name, category, lat, lng, osmId, address } = req.body;

    if (!name || !lat || !lng) {
      return res.status(400).json({ message: 'Name and coordinates are required' });
    }

    // Check if already saved
    const existing = await SavedPlace.findOne({ user: req.user.id, osmId });
    if (existing) {
      return res.status(400).json({ message: 'Place already saved!' });
    }

    const place = await SavedPlace.create({
      user: req.user.id,
      name,
      category,
      lat,
      lng,
      osmId,
      address,
    });

    res.status(201).json(place);
  } catch (error) {
    next(error);
  }
};

// @desc    Get all saved places for user
// @route   GET /api/user/places
// @access  Private
const getSavedPlaces = async (req, res, next) => {
  try {
    const places = await SavedPlace.find({ user: req.user.id }).sort({ savedAt: -1 });
    res.json(places);
  } catch (error) {
    next(error);
  }
};

// @desc    Delete a saved place
// @route   DELETE /api/user/places/:id
// @access  Private
const deleteSavedPlace = async (req, res, next) => {
  try {
    const place = await SavedPlace.findById(req.params.id);

    if (!place) {
      return res.status(404).json({ message: 'Place not found' });
    }

    if (place.user.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to delete this place' });
    }

    await place.deleteOne();
    res.json({ message: 'Place removed', id: req.params.id });
  } catch (error) {
    next(error);
  }
};

// @desc    Send OTP to logged-in user's email for account deletion
// @route   POST /api/user/delete-otp
// @access  Private
const sendDeleteAccountOTP = async (req, res, next) => {
  try {
    const email = req.user?.email?.toLowerCase();
    if (!email) {
      return res.status(400).json({ message: 'No email address associated with this account' });
    }

    // Clear any prior delete-account OTPs so only the latest code is active
    await EmailOTP.deleteMany({ email, purpose: 'delete_account' });

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    await EmailOTP.create({ email, code, purpose: 'delete_account' });

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 12px; background-color: #111827; color: #fff;">
        <h2 style="color: #ef4444; text-align: center;">Where To? — Account Deletion</h2>
        <p>Hello ${req.user.username || ''},</p>
        <p>You requested to permanently delete your Where To? account and all associated data. Enter the 6-digit verification code below to confirm deletion:</p>
        <div style="background-color: #1f2937; padding: 15px; text-align: center; border-radius: 8px; font-size: 24px; font-weight: bold; letter-spacing: 4px; color: #f87171; margin: 20px 0; border: 1px solid #374151;">
          ${code}
        </div>
        <p style="color: #9ca3af; font-size: 12px; text-align: center;">This code is valid for 5 minutes. If you did not request account deletion, please ignore this email and secure your account.</p>
      </div>
    `;

    const { sent: emailSent, error: emailError } = await sendEmail({
      to: email,
      subject: 'Confirm Account Deletion - Where To?',
      html: htmlBody,
    });

    if (!emailSent) {
      await EmailOTP.deleteMany({ email, purpose: 'delete_account' });
      console.error(`❌ Delete Account OTP email failed for ${email}:`, emailError);
      return res.status(500).json({
        message: emailError
          ? `Failed to send OTP email: ${emailError}`
          : 'Failed to send OTP email. Check your Gmail App Password (EMAIL_PASS) or BREVO_API_KEY in backend/.env.',
      });
    }

    res.json({
      message: 'Verification code sent to your email.',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify OTP and delete user account and all related data
// @route   DELETE /api/user
// @access  Private
const deleteAccount = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const email = req.user.email?.toLowerCase();
    const code = req.body?.code || req.query?.code;

    if (!code || !String(code).trim()) {
      return res.status(400).json({ message: 'Verification code (OTP) is required to delete your account' });
    }

    const otpRecord = await EmailOTP.findOne({
      email,
      code: String(code).trim(),
      purpose: 'delete_account',
    });

    if (!otpRecord) {
      return res.status(400).json({ message: 'Invalid or expired verification code' });
    }

    // 1. Delete rooms hosted by the user and remove user references from all other rooms
    const hostedRooms = await Room.find({ host: userId }).select('_id');
    const hostedRoomIds = hostedRooms.map((r) => r._id);

    await Room.deleteMany({ host: userId });
    await Room.updateMany(
      {
        $or: [
          { members: userId },
          { pastMembers: userId },
          { 'joinRequests.user': userId },
        ],
      },
      {
        $pull: {
          members: userId,
          pastMembers: userId,
          joinRequests: { user: userId },
        },
      }
    );

    // 2. Delete room messages sent by user or belonging to deleted hosted rooms
    const messageFilter = hostedRoomIds.length > 0
      ? { $or: [{ sender: userId }, { room: { $in: hostedRoomIds } }] }
      : { sender: userId };
    await Message.deleteMany(messageFilter);

    const io = req.app.get('io');
    const deletedUsername = req.user.username || 'A member';

    // 3. Handle OutingPlans based on group size:
    // - If plan has <= 2 total participants: delete the plan and notify remaining user
    // - If plan has > 2 total participants: keep the plan, remove deleted user, and notify remaining members
    const hostedRoomIdSet = new Set(hostedRoomIds.map((id) => id.toString()));
    const userPlans = await OutingPlan.find({
      $or: [{ creator: userId }, { members: userId }],
    });

    for (const plan of userPlans) {
      const uniqueParticipants = Array.from(
        new Set([
          ...(plan.creator ? [plan.creator.toString()] : []),
          ...(plan.members || []).map((m) => m.toString()),
        ])
      );
      const remainingMemberIds = uniqueParticipants.filter((id) => id !== userId);

      if (uniqueParticipants.length <= 2) {
        await OutingPlan.findByIdAndDelete(plan._id);

        if (remainingMemberIds.length > 0) {
          const notifications = remainingMemberIds.map((memberId) => ({
            user: memberId,
            title: '🚨 Hangout Plan Removed',
            message: `@${deletedUsername}'s account was deleted, so the hangout plan for "${plan.placeName}" has been cancelled.`,
            type: 'info',
          }));
          const savedNotifs = await Notification.insertMany(notifications);
          if (io) {
            savedNotifs.forEach((notif) => {
              io.emit(`notification-${notif.user.toString()}`, notif);
            });
            remainingMemberIds.forEach((uid) => {
              io.emit(`outing-plan-updated-${uid}`);
            });
          }
        }
      } else {
        // More than 2 participants: keep the plan, remove deleted user, reassign creator if needed
        plan.members = remainingMemberIds;
        if (plan.creator && plan.creator.toString() === userId) {
          plan.creator = remainingMemberIds[0];
        }
        if (plan.roomId && hostedRoomIdSet.has(plan.roomId.toString())) {
          plan.roomId = null;
        }
        await plan.save();

        if (remainingMemberIds.length > 0) {
          const notifications = remainingMemberIds.map((memberId) => ({
            user: memberId,
            title: '👤 Member Removed from Hangout Plan',
            message: `@${deletedUsername}'s account was deleted, so they have been removed from the hangout plan for "${plan.placeName}".`,
            type: 'info',
          }));
          const savedNotifs = await Notification.insertMany(notifications);
          if (io) {
            savedNotifs.forEach((notif) => {
              io.emit(`notification-${notif.user.toString()}`, notif);
            });
            remainingMemberIds.forEach((uid) => {
              io.emit(`outing-plan-updated-${uid}`);
            });
          }
        }
      }
    }

    // Also delete any remaining outing plans tied strictly to deleted hosted rooms where deleted user wasn't listed
    if (hostedRoomIds.length > 0) {
      await OutingPlan.deleteMany({ roomId: { $in: hostedRoomIds } });
    }

    // 4. Delete user's saved places
    await SavedPlace.deleteMany({ user: userId });

    // 5. Delete user's notifications
    await Notification.deleteMany({ user: userId });

    // 6. Delete user's memories and their Cloudinary assets
    const memories = await Memory.find({ user: userId }).select('publicId');
    if (memories.length > 0) {
      await Promise.allSettled(
        memories
          .filter((m) => m.publicId)
          .map((m) => cloudinary.uploader.destroy(m.publicId))
      );
      await Memory.deleteMany({ user: userId });
    }

    // 7. Delete all direct messages and chat requests involving the user
    await DirectMessage.deleteMany({ $or: [{ sender: userId }, { receiver: userId }] });
    await ChatRequest.deleteMany({ $or: [{ sender: userId }, { receiver: userId }] });

    // 8. Handle HangoutPosts:
    // - Author's own posts are deleted (and accepted users notified)
    // - Posts where user was an accepter: remove user, reopen if filled, and notify author
    const authoredPosts = await HangoutPost.find({ author: userId });
    for (const post of authoredPosts) {
      const accepterIds = Array.from(
        new Set((post.acceptedBy || []).map((a) => a.user.toString()).filter((id) => id !== userId))
      );
      if (accepterIds.length > 0) {
        const notifications = accepterIds.map((uid) => ({
          user: uid,
          title: '🚨 Hangout Post Removed',
          message: `@${deletedUsername}'s account was deleted, so their hangout post "${post.title || post.place || 'Hangout'}" is no longer active.`,
          type: 'info',
        }));
        const savedNotifs = await Notification.insertMany(notifications);
        if (io) {
          savedNotifs.forEach((notif) => {
            io.emit(`notification-${notif.user.toString()}`, notif);
          });
        }
      }
      await post.deleteOne();
      if (io) {
        io.emit('hangout-deleted', { id: post._id.toString() });
      }
    }

    const acceptedPosts = await HangoutPost.find({ 'acceptedBy.user': userId });
    for (const post of acceptedPosts) {
      post.acceptedBy = (post.acceptedBy || []).filter((a) => a.user.toString() !== userId);
      if (post.groupType === 'duo') {
        // Duo (2-person) hangout post loses its only partner; notify author and delete or reopen
        const authorId = post.author.toString();
        await post.deleteOne();
        const notif = await Notification.create({
          user: authorId,
          title: '🚨 Hangout Plan Cancelled',
          message: `@${deletedUsername}'s account was deleted, so the 2-person hangout "${post.title || post.place || 'Hangout'}" has been removed.`,
          type: 'info',
        });
        if (io) {
          io.emit(`notification-${authorId}`, notif);
          io.emit('hangout-deleted', { id: post._id.toString() });
        }
      } else {
        // Group (>2) hangout post: keep post, remove deleted user, reopen if below maxPeople, notify author
        if (post.status === 'filled' && 1 + post.acceptedBy.length < post.maxPeople) {
          post.status = 'open';
        }
        await post.save();
        const authorId = post.author.toString();
        const notif = await Notification.create({
          user: authorId,
          title: '👤 Member Removed from Hangout',
          message: `@${deletedUsername}'s account was deleted and they were removed from your group hangout "${post.title || post.place || 'Hangout'}".`,
          type: 'info',
        });
        if (io) {
          io.emit(`notification-${authorId}`, notif);
          const populatedPost = await HangoutPost.findById(post._id)
            .populate('author', 'username name avatar')
            .populate('acceptedBy.user', 'username name avatar');
          if (populatedPost) {
            io.emit('hangout-updated', populatedPost);
          }
        }
      }
    }

    // 9. Delete all OTP records for the user's email
    if (email) {
      await EmailOTP.deleteMany({ email });
    }

    // 10. Delete the User document itself
    await User.findByIdAndDelete(userId);

    res.json({ message: 'Account and all associated data successfully deleted' });
  } catch (error) {
    next(error);
  }
};

const getUserProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).select(
      'username name bio avatar location isLocationPublic socialLinks createdAt'
    );
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const isOwner = req.user.id === user._id.toString();
    const savedPlacesCount = await SavedPlace.countDocuments({ user: user._id });

    // Accepted chat requests = Friends
    const acceptedRequests = await ChatRequest.find({
      status: 'accepted',
      $or: [{ sender: user._id }, { receiver: user._id }],
    })
      .populate('sender', 'username name avatar')
      .populate('receiver', 'username name avatar')
      .sort({ createdAt: -1 });

    const friendsMap = new Map();
    for (const reqDoc of acceptedRequests) {
      const friendUser =
        reqDoc.sender?._id?.toString() === user._id.toString()
          ? reqDoc.receiver
          : reqDoc.sender;

      if (friendUser && friendUser._id && !friendsMap.has(friendUser._id.toString())) {
        friendsMap.set(friendUser._id.toString(), {
          _id: friendUser._id,
          username: friendUser.username,
          name: friendUser.name || '',
          avatar: friendUser.avatar || '',
        });
      }
    }

    const friends = Array.from(friendsMap.values());
    const locationVisible = user.isLocationPublic !== false || isOwner;

    res.json({
      _id: user._id,
      username: user.username,
      name: user.name || '',
      bio: user.bio || '',
      avatar: user.avatar,
      location: locationVisible ? user.location || '' : '',
      isLocationPublic: user.isLocationPublic !== false,
      socialLinks: user.socialLinks || {
        instagram: '',
        github: '',
        linkedin: '',
        twitter: '',
        website: '',
      },
      friendsCount: friends.length,
      friends,
      createdAt: user.createdAt,
      savedPlacesCount,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { savePlace, getSavedPlaces, deleteSavedPlace, sendDeleteAccountOTP, deleteAccount, getUserProfile };


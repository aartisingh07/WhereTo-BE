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

    // 3. Delete outing plans created by user or tied to deleted hosted rooms, and pull from others
    const planFilter = hostedRoomIds.length > 0
      ? { $or: [{ creator: userId }, { roomId: { $in: hostedRoomIds } }] }
      : { creator: userId };
    await OutingPlan.deleteMany(planFilter);
    await OutingPlan.updateMany({ members: userId }, { $pull: { members: userId } });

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

    // 8. Delete user's hangout posts and remove user from acceptedBy lists
    await HangoutPost.deleteMany({ author: userId });
    await HangoutPost.updateMany(
      { 'acceptedBy.user': userId },
      { $pull: { acceptedBy: { user: userId } } }
    );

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
    const user = await User.findById(req.params.id).select('username name bio avatar createdAt');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    const savedPlacesCount = await SavedPlace.countDocuments({ user: user._id });
    res.json({
      _id: user._id,
      username: user.username,
      name: user.name || '',
      bio: user.bio || '',
      avatar: user.avatar,
      createdAt: user.createdAt,
      savedPlacesCount
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { savePlace, getSavedPlaces, deleteSavedPlace, sendDeleteAccountOTP, deleteAccount, getUserProfile };


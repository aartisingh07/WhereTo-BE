const OutingPlan = require('../models/OutingPlan');
const Notification = require('../models/Notification');

const checkReminders = async (io) => {
  try {
    const now = new Date();
    // 24 hours from now (for room plans without an explicit remindAt)
    const targetTime = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    // Avoid triggering ancient missed plans older than 24h past their event time
    const recentCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Trigger plans where:
    // 1. Explicit remindAt has arrived (remindAt <= now) and event is not stale, OR
    // 2. No explicit remindAt (legacy/room plans) and event is within the next 24 hours
    const plans = await OutingPlan.find({
      reminderSent: { $ne: true },
      $or: [
        {
          remindAt: { $ne: null, $lte: now },
          dateTime: { $gte: recentCutoff },
        },
        {
          remindAt: null,
          dateTime: { $gte: now, $lte: targetTime },
        },
      ],
    });

    for (const plan of plans) {
      const formattedTime = new Date(plan.dateTime).toLocaleString([], {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      const notifications = plan.members.map((memberId) => ({
        user: memberId,
        title: '📅 Hangout Reminder!',
        message: `It's time for your planned meetup at "${plan.placeName}" (${formattedTime})${plan.notes ? ` — ${plan.notes}` : ''}!`,
        type: 'reminder',
      }));

      // Mark as sent
      plan.reminderSent = true;
      await plan.save();

      if (notifications.length > 0) {
        const savedNotifs = await Notification.insertMany(notifications);

        // Emit real-time notification socket event to each member with MongoDB ID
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
    }
  } catch (error) {
    console.error('Error running background reminder check:', error);
  }
};

const startReminderScheduler = (io) => {
  // Check every 30 seconds so date/time notifications fire promptly
  setInterval(() => {
    checkReminders(io);
  }, 30 * 1000);

  // Also run immediately on startup
  checkReminders(io);
};

module.exports = startReminderScheduler;

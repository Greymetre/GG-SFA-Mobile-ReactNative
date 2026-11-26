import notifee, {
  AlarmType,
  AndroidImportance,
  RepeatFrequency,
  TriggerType,
  type TimestampTrigger,
} from '@notifee/react-native';
import axiosClient from '../api/AxiosClient';
import store from '../components/redux/Store';

/**
 * Daily on-device attendance reminders.
 *  - 9:30 AM  → "Punch in" reminder, unless the user has already punched in today.
 *  - 8:30 PM  → "Punch out" reminder, only if the user punched in today and has not punched out.
 *
 * Reminders repeat daily, so they still fire on days the app is never opened.
 * Every time the punch status is known, the next occurrence is moved past today
 * if the action is already done.
 */

export type AttendanceStatus = 'not_punched_in' | 'punched_in' | 'punched_out';

const CHANNEL_ID = 'attendance-reminders';
const PUNCH_IN_ID = 'attendance-reminder-punch-in';
const PUNCH_OUT_ID = 'attendance-reminder-punch-out';

const PUNCH_IN_TIME = {hour: 9, minute: 30};
const PUNCH_OUT_TIME = {hour: 20, minute: 30};

const todayInIndia = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/** Next occurrence of hour:minute; `skipToday` forces it to tomorrow or later. */
const nextOccurrence = ({hour, minute}: {hour: number; minute: number}, skipToday: boolean) => {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  if (skipToday || date.getTime() <= Date.now()) date.setDate(date.getDate() + 1);
  return date.getTime();
};

const schedule = async (id: string, title: string, body: string, timestamp: number) => {
  const channelId = await notifee.createChannel({
    id: CHANNEL_ID,
    name: 'Attendance Reminders',
    importance: AndroidImportance.HIGH,
  });
  const trigger: TimestampTrigger = {
    type: TriggerType.TIMESTAMP,
    timestamp,
    repeatFrequency: RepeatFrequency.DAILY,
    // Fires even in Doze without needing the SCHEDULE_EXACT_ALARM permission.
    alarmManager: {type: AlarmType.SET_AND_ALLOW_WHILE_IDLE},
  };
  await notifee.createTriggerNotification(
    {
      id,
      title,
      body,
      data: {type: 'attendance_reminder'},
      android: {channelId, importance: AndroidImportance.HIGH, pressAction: {id: 'default'}},
    },
    trigger,
  );
};

let lastSyncedKey = '';

export const syncAttendanceReminders = async (status: AttendanceStatus) => {
  // Avoid rescheduling on every screen focus when nothing changed.
  const key = `${todayInIndia()}|${status}`;
  if (key === lastSyncedKey) return;

  try {
    await schedule(
      PUNCH_IN_ID,
      'Punch In Reminder',
      "You haven't punched in yet today. Please mark your attendance.",
      nextOccurrence(PUNCH_IN_TIME, status !== 'not_punched_in'),
    );
    await schedule(
      PUNCH_OUT_ID,
      'Punch Out Reminder',
      "You haven't punched out yet today. Please punch out to close your day.",
      nextOccurrence(PUNCH_OUT_TIME, status !== 'punched_in'),
    );
    lastSyncedKey = key;
  } catch (error) {
    console.warn('Unable to schedule attendance reminders:', error);
  }
};

/** Fetches today's punch status and syncs reminders (used on app start). */
export const refreshAttendanceReminders = async () => {
  if (!store.getState().auth?.token) return;
  try {
    const response = await axiosClient.get('api/getPunchin');
    const latest = response?.data?.status === 'success' ? response?.data?.data?.[0] : undefined;
    const isToday = latest?.punchin_date === todayInIndia();
    await syncAttendanceReminders(
      !isToday ? 'not_punched_in' : latest?.punchout_date ? 'punched_out' : 'punched_in',
    );
  } catch (error) {
    console.warn('Unable to refresh attendance reminders:', error);
  }
};

export const cancelAttendanceReminders = async () => {
  lastSyncedKey = '';
  try {
    await notifee.cancelTriggerNotifications([PUNCH_IN_ID, PUNCH_OUT_ID]);
  } catch (error) {
    console.warn('Unable to cancel attendance reminders:', error);
  }
};

/** Cancels reminders as soon as the user logs out. */
export const subscribeToAttendanceReminderAuth = () => {
  let hadToken = Boolean(store.getState().auth?.token);
  return store.subscribe(() => {
    const hasToken = Boolean(store.getState().auth?.token);
    if (hadToken && !hasToken) void cancelAttendanceReminders();
    hadToken = hasToken;
  });
};

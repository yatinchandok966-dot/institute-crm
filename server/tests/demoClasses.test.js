import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeDemoClass,
  isTrainerAssignedToDemo,
  parseTimeToMinutes,
  computeTimeWindow,
  findDemoSchedulingConflicts,
} from '../routes/demoClasses.js';
import { sendDemoLifecycleEmail } from '../services/emailService.js';

test('isTrainerAssignedToDemo enforces strict assignment for trainer role', () => {
  const demoRow = { id: 10, trainer_id: 5, trainer_name: 'Deepika Sharma' };

  assert.equal(isTrainerAssignedToDemo({ role: 'director', id: 1 }, demoRow), true);
  assert.equal(isTrainerAssignedToDemo({ role: 'counselor', id: 2 }, demoRow), true);

  assert.equal(isTrainerAssignedToDemo({ role: 'trainer', trainer_id: 5, name: 'Deepika Sharma' }, demoRow), true);
  assert.equal(isTrainerAssignedToDemo({ role: 'trainer', trainer_id: 9, name: 'Other Trainer' }, demoRow), false);
  assert.equal(
    isTrainerAssignedToDemo({ role: 'trainer', name: 'deepika sharma' }, { id: 11, trainer_id: null, trainer_name: 'Deepika Sharma' }),
    true
  );
  assert.equal(
    isTrainerAssignedToDemo({ role: 'trainer', name: 'Someone Else' }, { id: 11, trainer_id: null, trainer_name: 'Deepika Sharma' }),
    false
  );
});

test('parseTimeToMinutes and computeTimeWindow handle 12h/24h formats and durations', () => {
  assert.equal(parseTimeToMinutes('11:00 AM'), 660);
  assert.equal(parseTimeToMinutes('02:30 PM'), 870);
  assert.equal(parseTimeToMinutes('14:45'), 885);

  const w = computeTimeWindow('11:00', '', 90);
  assert.equal(w.startTime, '11:00');
  assert.equal(w.endTime, '12:30');
  assert.equal(w.durationMinutes, 90);
});

test('findDemoSchedulingConflicts prevents trainer, student, and classroom overlaps', () => {
  const existing = [
    {
      id: 1,
      demo_code: 'DEMO-2026-0001',
      lead_id: 101,
      lead_name: 'Aarav',
      lead_phone: '+91 9876543210',
      lead_email: 'aarav@gmail.com',
      trainer_id: 5,
      trainer_name: 'Deepika',
      start_time: '11:00',
      end_time: '12:00',
      demo_mode: 'Offline',
      classroom: 'Lab 1',
      branch: 'Main',
      demo_status: 'Scheduled',
    },
    {
      id: 2,
      demo_code: 'DEMO-2026-0002',
      lead_id: 102,
      lead_name: 'Riya',
      trainer_id: 5,
      trainer_name: 'Deepika',
      start_time: '14:00',
      end_time: '15:00',
      demo_mode: 'Online',
      demo_status: 'Cancelled',
    },
  ];

  // Trainer conflict on overlapping 11:30-12:30
  const trainerConflict = findDemoSchedulingConflicts(existing, {
    leadId: 200,
    leadPhone: '9000000000',
    trainerId: 5,
    trainerName: 'Deepika',
    startTime: '11:30',
    endTime: '12:30',
    demoMode: 'Online',
  });
  assert.equal(trainerConflict?.conflictType, 'trainer');

  // Student conflict on overlapping time with different trainer
  const studentConflict = findDemoSchedulingConflicts(existing, {
    leadId: 101,
    trainerId: 8,
    trainerName: 'Deepak',
    startTime: '11:15',
    endTime: '12:00',
    demoMode: 'Online',
  });
  assert.equal(studentConflict?.conflictType, 'student');

  // Classroom conflict on Offline demo with different trainer & student
  const roomConflict = findDemoSchedulingConflicts(existing, {
    leadId: 205,
    leadPhone: '9111111111',
    trainerId: 8,
    trainerName: 'Deepak',
    startTime: '11:00',
    endTime: '11:45',
    demoMode: 'Offline',
    classroom: 'lab 1',
    branch: 'Main',
  });
  assert.equal(roomConflict?.conflictType, 'classroom');

  // Cancelled demo or non-overlapping slot does NOT conflict
  const ok1 = findDemoSchedulingConflicts(existing, {
    leadId: 205,
    trainerId: 5,
    trainerName: 'Deepika',
    startTime: '14:00',
    endTime: '15:00',
    demoMode: 'Online',
  });
  assert.equal(ok1, null);
});

test('serializeDemoClass and sendDemoLifecycleEmail behave cleanly', async () => {
  const row = {
    id: 1,
    demo_code: 'DEMO-2026-0001',
    lead_id: 42,
    lead_name: 'Aarav',
    interested_course: 'MERN Stack',
    assigned_counsellor: 'Priya Verma',
    trainer_id: 5,
    trainer_name: 'Deepika Sharma',
    demo_date: '2026-12-19',
    demo_time: '11:00 AM',
    start_time: '11:00',
    end_time: '12:00',
    duration_minutes: 60,
    demo_mode: 'Online',
    session_type: 'Individual',
    demo_status: 'Completed',
    attendance_status: 'Present',
    interest_level: 'Hot',
    knowledge_level: 'Intermediate',
    trainer_feedback: 'Very interested, ready for weekend batch.',
    recommended_course: 'Full Stack MERN + AI',
    next_follow_up_date: '2026-12-20',
    batch_transfer_request: true,
    admission_status: 'Follow-Up Required',
  };

  const out = serializeDemoClass(row);
  assert.equal(out.demoCode, 'DEMO-2026-0001');
  assert.equal(out.attendanceStatus, 'Present');
  assert.equal(out.knowledgeLevel, 'Intermediate');

  const mailRes = await sendDemoLifecycleEmail({
    kind: 'confirmation',
    toEmail: 'aarav@example.com',
    studentName: 'Aarav',
    demoCode: 'DEMO-2026-0001',
    course: 'MERN Stack',
    demoDate: '2026-12-19',
    startTime: '11:00 AM',
  });
  assert.equal(mailRes.sent, false);
  assert.equal(mailRes.skipped, true);
});

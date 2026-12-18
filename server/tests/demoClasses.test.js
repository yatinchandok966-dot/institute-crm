import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeDemoClass, isTrainerAssignedToDemo } from '../routes/demoClasses.js';

test('isTrainerAssignedToDemo enforces strict assignment for trainer role', () => {
  const demoRow = { id: 10, trainer_id: 5, trainer_name: 'Deepika Sharma' };

  assert.equal(isTrainerAssignedToDemo({ role: 'director', id: 1 }, demoRow), true);
  assert.equal(isTrainerAssignedToDemo({ role: 'counselor', id: 2 }, demoRow), true);

  assert.equal(isTrainerAssignedToDemo({ role: 'trainer', trainer_id: 5, name: 'Deepika Sharma' }, demoRow), true);
  assert.equal(isTrainerAssignedToDemo({ role: 'trainer', trainer_id: 9, name: 'Other Trainer' }, demoRow), false);
  assert.equal(isTrainerAssignedToDemo({ role: 'trainer', name: 'deepika sharma' }, { id: 11, trainer_id: null, trainer_name: 'Deepika Sharma' }), true);
  assert.equal(isTrainerAssignedToDemo({ role: 'trainer', name: 'Someone Else' }, { id: 11, trainer_id: null, trainer_name: 'Deepika Sharma' }), false);
});

test('serializeDemoClass formats all required Demo Class fields cleanly', () => {
  const row = {
    id: 1,
    lead_id: 42,
    lead_name: 'Aarav',
    interested_course: 'MERN Stack',
    assigned_counsellor: 'Priya Verma',
    trainer_id: 5,
    trainer_name: 'Deepika Sharma',
    demo_date: '2026-12-19',
    demo_time: '11:00 AM',
    demo_mode: 'Online',
    demo_status: 'Completed',
    interest_level: 'Hot',
    trainer_feedback: 'Very interested, ready for weekend batch.',
    recommended_course: 'Full Stack MERN + AI',
    next_follow_up_date: '2026-12-20',
    batch_transfer_request: true,
    batch_transfer_notes: 'Prefers evening slot',
    admission_status: 'Follow-Up Required',
  };

  const out = serializeDemoClass(row);
  assert.equal(out.leadName, 'Aarav');
  assert.equal(out.interestedCourse, 'MERN Stack');
  assert.equal(out.assignedCounsellor, 'Priya Verma');
  assert.equal(out.demoDate, '2026-12-19');
  assert.equal(out.demoTime, '11:00 AM');
  assert.equal(out.demoMode, 'Online');
  assert.equal(out.interestLevel, 'Hot');
  assert.equal(out.trainerFeedback, 'Very interested, ready for weekend batch.');
  assert.equal(out.recommendedCourse, 'Full Stack MERN + AI');
  assert.equal(out.nextFollowUpDate, '2026-12-20');
  assert.equal(out.batchTransferRequest, true);
  assert.equal(out.admissionStatus, 'Follow-Up Required');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCollegeName,
  doesLeadMatchCollege,
  computeCollegeAndVisitLeadStats,
} from '../routes/colleges.js';

test('normalizeCollegeName and doesLeadMatchCollege match student form college names accurately', () => {
  assert.equal(normalizeCollegeName('  Xavier Institute, Mumbai '), 'xavier institute mumbai');

  assert.equal(doesLeadMatchCollege('xavier institute', 'Xavier Institute', 'Mumbai'), true);
  assert.equal(doesLeadMatchCollege('Xavier Institute, Mumbai', 'Xavier Institute', 'Mumbai'), true);
  assert.equal(doesLeadMatchCollege('Hindu College Amritsar', 'Hindu College', 'Amritsar'), true);
  assert.equal(doesLeadMatchCollege('Random Other College', 'Hindu College', 'Amritsar'), false);
});

test('computeCollegeAndVisitLeadStats counts QR/link leads per college and visit without double counting', () => {
  const colleges = [
    { id: 1, name: 'Xavier Institute', city: 'Mumbai' },
    { id: 2, name: 'Hindu College', city: 'Amritsar' },
  ];
  const visits = [
    { id: 10, college_id: 1, visit_date: '2026-12-10' },
    { id: 11, college_id: 1, visit_date: '2026-12-18' },
  ];
  const leads = [
    { id: 101, college_university: 'Xavier Institute', lead_source: 'QR Code (Campus Reception)', created_date: '2026-12-12' },
    { id: 102, college_university: 'xavier institute, mumbai', lead_source: 'QR Code (Campus Reception)', created_date: '2026-12-18' },
    { id: 103, college_university: 'Hindu College', lead_source: 'QR Code (Campus Reception)', created_date: '2026-12-18' },
  ];

  const stats = computeCollegeAndVisitLeadStats(colleges, visits, leads);

  assert.equal(stats.collegeMatchedCounts.get(1), 2);
  assert.equal(stats.collegeQrCounts.get(1), 2);
  assert.equal(stats.collegeMatchedCounts.get(2), 1);

  assert.equal(stats.visitAutoCounts.get(10), 1);
  assert.equal(stats.visitAutoCounts.get(11), 1);
});

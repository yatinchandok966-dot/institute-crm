import { pool, withDbContext } from '../db.js';

const dbQuery = (req, sql, params = []) =>
  req?.user
    ? withDbContext(req.user, (client) => client.query(sql, params))
    : pool.query(sql, params);

export async function syncStudentBatchEverywhere(
  req,
  { studentId, batchId, batchName, trainerName }
) {
  const result = { enrollmentsUpdated: 0, studentsUpdated: 0, admissionsUpdated: 0 };
  if (!studentId || !batchId) return result;

  // 1. Inspect actual columns so we never silently fail on schema differences
  const colRes = await dbQuery(
    req,
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name IN ('enrollments', 'students', 'admissions', 'admission')`
  );
  const colsByTable = {};
  for (const r of colRes.rows) {
    if (!colsByTable[r.table_name]) colsByTable[r.table_name] = new Set();
    colsByTable[r.table_name].add(r.column_name);
  }
  const eCols = colsByTable.enrollments || new Set();
  const sCols = colsByTable.students || new Set();
  const aCols = colsByTable.admissions || colsByTable.admission || new Set();
  const admissionsTable = colsByTable.admissions
    ? 'admissions'
    : colsByTable.admission
    ? 'admission'
    : null;

  // 2. Load student row
  const stuRes = await dbQuery(req, 'SELECT * FROM students WHERE id = $1 LIMIT 1', [studentId]);
  const stu = stuRes.rows[0];
  if (!stu) return result;

  const fullName =
    stu.full_name ||
    stu.name ||
    [stu.first_name, stu.last_name].filter(Boolean).join(' ').trim();

  let resolvedTrainerName = trainerName || '';
  if (!resolvedTrainerName) {
    const bRes = await dbQuery(
      req,
      `SELECT b.batch_name, COALESCE(t.name, b.instructor_name, '') AS trainer_name
       FROM batches b
       LEFT JOIN trainers t ON b.trainer_id = t.id
       WHERE b.id = $1 LIMIT 1`,
      [batchId]
    );
    resolvedTrainerName = bRes.rows[0]?.trainer_name || '';
  }

  let linkedAdmissionId = stu.admission_id || null;
  if (!linkedAdmissionId && eCols.has('admission_id')) {
    const enrLink = await dbQuery(
      req,
      `SELECT admission_id FROM enrollments
       WHERE student_id = $1 AND admission_id IS NOT NULL
       ORDER BY id DESC LIMIT 1`,
      [studentId]
    ).catch(() => ({ rows: [] }));
    linkedAdmissionId = enrLink.rows[0]?.admission_id || null;
  }

  // 3. Update enrollments
  if (eCols.has('batch_id')) {
    const where = ['student_id = $2'];
    if (eCols.has('deleted_at')) where.push('deleted_at IS NULL');
    if (eCols.has('lifecycle_status')) {
      where.push("COALESCE(lifecycle_status, 'Active') IN ('Active', 'On Hold')");
    }
    let upd = await dbQuery(
      req,
      `UPDATE enrollments SET batch_id = $1 WHERE ${where.join(' AND ')}`,
      [batchId, studentId]
    );
    result.enrollmentsUpdated = upd.rowCount || 0;

    if (result.enrollmentsUpdated === 0) {
      upd = await dbQuery(
        req,
        `UPDATE enrollments SET batch_id = $1 WHERE student_id = $2`,
        [batchId, studentId]
      );
      result.enrollmentsUpdated = upd.rowCount || 0;
    }
  }

  // 4. Update students denormalized batch columns
  if (sCols.size > 0) {
    const sets = [];
    const params = [];
    const p = (v) => {
      params.push(v);
      return `$${params.length}`;
    };
    const pName = p(batchName || '');
    if (sCols.has('batch')) sets.push(`batch = ${pName}`);
    if (sCols.has('batch_name')) sets.push(`batch_name = ${pName}`);
    if (sCols.has('current_batch')) sets.push(`current_batch = ${pName}`);
    if (sCols.has('allotted_batch')) sets.push(`allotted_batch = ${pName}`);
    if (sCols.has('batch_id')) {
      const pId = p(batchId);
      sets.push(`batch_id = ${pId}`);
    }
    if (sCols.has('updated_at')) sets.push('updated_at = NOW()');

    if (sets.length > 0) {
      const pStuId = p(studentId);
      const upd = await dbQuery(
        req,
        `UPDATE students SET ${sets.join(', ')} WHERE id = ${pStuId}`,
        params
      );
      result.studentsUpdated = upd.rowCount || 0;
    }
  }

  // 5. Update admissions table (Admissions Register display)
  if (admissionsTable && aCols.size > 0) {
    const sets = [];
    const params = [];
    const p = (v) => {
      params.push(v);
      return `$${params.length}`;
    };

    const pBatchName = p(batchName || '');
    if (aCols.has('batch')) sets.push(`batch = ${pBatchName}`);
    if (aCols.has('batch_name')) sets.push(`batch_name = ${pBatchName}`);
    if (aCols.has('allotted_batch')) sets.push(`allotted_batch = ${pBatchName}`);
    if (aCols.has('current_batch')) sets.push(`current_batch = ${pBatchName}`);
    if (aCols.has('batch_id')) {
      const pBatchId = p(batchId);
      sets.push(`batch_id = ${pBatchId}`);
    }
    if (resolvedTrainerName) {
      const pTrainer = p(resolvedTrainerName);
      if (aCols.has('trainer')) sets.push(`trainer = ${pTrainer}`);
      if (aCols.has('trainer_name')) sets.push(`trainer_name = ${pTrainer}`);
      if (aCols.has('instructor_name')) sets.push(`instructor_name = ${pTrainer}`);
    }
    if (aCols.has('updated_at')) sets.push('updated_at = NOW()');

    if (sets.length > 0) {
      const whereParts = [];

      if (linkedAdmissionId && aCols.has('id')) {
        const pLinked = p(linkedAdmissionId);
        whereParts.push(`id = ${pLinked}`);
      }
      if (aCols.has('student_id')) {
        const pStuId = p(studentId);
        whereParts.push(`student_id = ${pStuId}`);
      }
      if (aCols.has('admission_no') && stu.admission_no) {
        const pAdmNo = p(String(stu.admission_no));
        whereParts.push(`LOWER(TRIM(COALESCE(admission_no, ''))) = LOWER(TRIM(${pAdmNo}))`);
      }
      if (aCols.has('phone') && stu.phone) {
        const cleanPhone = String(stu.phone).replace(/\D/g, '').slice(-10);
        if (cleanPhone.length === 10) {
          const pPhone = p(cleanPhone);
          whereParts.push(
            `RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = ${pPhone}`
          );
        }
      }
      if (aCols.has('email') && stu.email) {
        const pEmail = p(String(stu.email).trim().toLowerCase());
        whereParts.push(`LOWER(TRIM(COALESCE(email, ''))) = ${pEmail}`);
      }
      if (aCols.has('student_name') && fullName) {
        const pName = p(String(fullName).trim());
        whereParts.push(
          `LOWER(TRIM(COALESCE(student_name, ''))) = LOWER(TRIM(${pName}))`
        );
      }

      const deletedFilters = [];
      if (aCols.has('deleted_at')) deletedFilters.push('deleted_at IS NULL');
      if (aCols.has('student_deleted')) {
        deletedFilters.push('COALESCE(student_deleted, FALSE) = FALSE');
      }

      if (whereParts.length > 0) {
        const sqlWhere = `(${whereParts.join(' OR ')})${
          deletedFilters.length ? ` AND ${deletedFilters.join(' AND ')}` : ''
        }`;
        const upd = await dbQuery(
          req,
          `UPDATE ${admissionsTable} SET ${sets.join(', ')} WHERE ${sqlWhere}`,
          params
        );
        result.admissionsUpdated = upd.rowCount || 0;
      }
    }
  }

  return result;
}
import { pool } from '../db.js';

let trainerProfileColumnsEnsured = false;
let ensurePromise = null;

export async function ensureTrainerProfileColumns() {
  if (trainerProfileColumnsEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await pool.query(`ALTER TABLE trainers ADD COLUMN IF NOT EXISTS alternate_phone VARCHAR(30) DEFAULT '';`);
      await pool.query(`ALTER TABLE trainers ADD COLUMN IF NOT EXISTS address TEXT DEFAULT '';`);
      await pool.query(`ALTER TABLE trainers ADD COLUMN IF NOT EXISTS photo_url TEXT DEFAULT '';`);
      trainerProfileColumnsEnsured = true;
      return true;
    } catch (err) {
      try {
        await pool.query('SELECT alternate_phone, address, photo_url FROM trainers LIMIT 1');
        trainerProfileColumnsEnsured = true;
        return true;
      } catch {
        console.warn('Trainer profile columns check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}
